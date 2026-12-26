#!/usr/bin/env python3
"""
Import & merge NGSL 1.2 and NAWL 1.2 vocabulary datasets into ../data/vocab.json.

Sources (in the same folder as this script):
  1. NGSL_1.2_stats.csv                     -> columns: Lemma, SFI Rank, SFI, Adjusted Frequency per Million (U)
  2. NGSL_1.2_with_English_definitions.xlsx -> columns: Word, Definitons (sic)
  3. NAWL_1.2_stats.csv                     -> columns: Word, Rank, Band, SFI, U
  4. NAWL_1.2_with_en_definitions.csv       -> columns: Meanings, English Definition, POS, J Translation

Rules:
  - Keeps all existing entries in vocab.json unchanged (no deletions).
  - Deduplicates by lowercase trimmed word.
  - NGSL rank 1-1000  -> level = "Basic",        category = "General"
  - NGSL rank 1001+   -> level = "Intermediate", category = "General"
  - NAWL (both files) -> level = "TOEFL Prep",   category = "Academic"
  - Uses openpyxl to read .xlsx if installed; otherwise falls back to stdlib zipfile + XML.
"""

from __future__ import annotations

import csv
import json
import re
import zipfile
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree as ET

SCRIPTS_DIR = Path(__file__).resolve().parent
VOCAB_JSON = SCRIPTS_DIR.parent / "data" / "vocab.json"

NGSL_STATS_CSV = SCRIPTS_DIR / "NGSL_1.2_stats.csv"
NGSL_DEFS_XLSX = SCRIPTS_DIR / "NGSL_1.2_with_English_definitions.xlsx"
NAWL_STATS_CSV = SCRIPTS_DIR / "NAWL_1.2_stats.csv"
NAWL_DEFS_CSV = SCRIPTS_DIR / "NAWL_1.2_with_en_definitions.csv"

POS_MAP = {
    "n": "noun",
    "n.": "noun",
    "n pl.": "noun",
    "noun": "noun",
    "v": "verb",
    "v.": "verb",
    "verb": "verb",
    "adj": "adjective",
    "adj.": "adjective",
    "adjective": "adjective",
    "adv": "adverb",
    "adv.": "adverb",
    "adverb": "adverb",
    "prep": "preposition",
    "prep.": "preposition",
    "preposition": "preposition",
    "det": "determiner",
    "determiner": "determiner",
    "pron": "pronoun",
    "pronoun": "pronoun",
    "conj": "conjunction",
    "prefix": "prefix",
    "suffix": "suffix",
    "undefined": "",
    "none": "",
    "": "",
}


def normalize_word(raw: object) -> str:
    return str(raw or "").strip()


def normalize_key(raw: object) -> str:
    return normalize_word(raw).lower()


def normalize_pos(raw: object) -> str:
    text = str(raw or "").strip()
    if not text:
        return ""
    return POS_MAP.get(text.lower(), text.lower())


def read_csv_rows(path: Path) -> tuple[list[str], list[dict[str, str]]]:
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        headers = [h.strip() if h else "" for h in (reader.fieldnames or [])]
        rows: list[dict[str, str]] = []
        for raw_row in reader:
            row = {(k.strip() if k else ""): (v.strip() if isinstance(v, str) else "") for k, v in raw_row.items()}
            if any(row.values()):
                rows.append(row)
        return headers, rows


def read_xlsx_rows(path: Path) -> tuple[list[str], list[dict[str, str]]]:
    """Read the first sheet of an .xlsx file using openpyxl if available, else stdlib XML."""
    try:
        import openpyxl  # type: ignore

        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        ws = wb.active
        all_rows = list(ws.iter_rows(values_only=True))
        wb.close()
        if not all_rows:
            return [], []
        headers = [str(h or "").strip() for h in all_rows[0]]
        rows: list[dict[str, str]] = []
        for values in all_rows[1:]:
            row = {}
            for idx, header in enumerate(headers):
                val = values[idx] if idx < len(values) else ""
                row[header] = str(val).strip() if val is not None else ""
            if any(row.values()):
                rows.append(row)
        return headers, rows
    except ImportError:
        return _read_xlsx_stdlib(path)


def _col_letters_to_index(col: str) -> int:
    idx = 0
    for ch in col:
        if ch.isalpha():
            idx = idx * 26 + (ord(ch.upper()) - ord("A") + 1)
    return idx - 1


def _read_xlsx_stdlib(path: Path) -> tuple[list[str], list[dict[str, str]]]:
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(path, "r") as zf:
        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            sst_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in sst_root.findall("m:si", ns):
                text_parts = [t.text or "" for t in si.findall(".//m:t", ns)]
                shared_strings.append("".join(text_parts))

        sheet_root = ET.fromstring(zf.read("xl/worksheets/sheet1.xml"))
        parsed_rows: list[list[str]] = []
        for row_el in sheet_root.findall(".//m:sheetData/m:row", ns):
            cells: dict[int, str] = {}
            max_idx = -1
            for c_el in row_el.findall("m:c", ns):
                ref = c_el.attrib.get("r", "")
                col_letters = re.sub(r"\d+", "", ref)
                c_idx = _col_letters_to_index(col_letters) if col_letters else (max_idx + 1)
                c_type = c_el.attrib.get("t", "")
                v_el = c_el.find("m:v", ns)
                is_el = c_el.find("m:is", ns)
                val = ""
                if c_type == "s" and v_el is not None and v_el.text is not None:
                    val = shared_strings[int(v_el.text)]
                elif c_type == "inlineStr" and is_el is not None:
                    val = "".join(t.text or "" for t in is_el.findall(".//m:t", ns))
                elif v_el is not None and v_el.text is not None:
                    val = v_el.text
                cells[c_idx] = val.strip()
                if c_idx > max_idx:
                    max_idx = c_idx
            if max_idx >= 0:
                row_vals = [cells.get(i, "") for i in range(max_idx + 1)]
                if any(row_vals):
                    parsed_rows.append(row_vals)

    if not parsed_rows:
        return [], []
    headers = [h.strip() for h in parsed_rows[0]]
    rows: list[dict[str, str]] = []
    for vals in parsed_rows[1:]:
        row = {headers[i]: (vals[i] if i < len(vals) else "") for i in range(len(headers))}
        if any(row.values()):
            rows.append(row)
    return headers, rows


def pick_col(headers: list[str], candidates: list[str]) -> str | None:
    lower_map = {h.lower(): h for h in headers}
    for cand in candidates:
        if cand.lower() in lower_map:
            return lower_map[cand.lower()]
    return None


def main() -> None:
    # 1. Load existing vocab.json
    existing: list[dict] = []
    if VOCAB_JSON.exists():
        with VOCAB_JSON.open("r", encoding="utf-8") as f:
            existing = json.load(f)
    seen_words: set[str] = {normalize_key(item.get("word")) for item in existing if item.get("word")}
    seen_ids: set[str] = {str(item.get("id")) for item in existing if item.get("id")}

    print(f"Existing vocab.json entries: {len(existing)}")

    # 2. Read all 4 source files and display headers
    ngsl_stats_headers, ngsl_stats_rows = read_csv_rows(NGSL_STATS_CSV)
    ngsl_defs_headers, ngsl_defs_rows = read_xlsx_rows(NGSL_DEFS_XLSX)
    nawl_stats_headers, nawl_stats_rows = read_csv_rows(NAWL_STATS_CSV)
    nawl_defs_headers, nawl_defs_rows = read_csv_rows(NAWL_DEFS_CSV)

    print("Headers:")
    print(f"  NGSL stats : {ngsl_stats_headers} ({len(ngsl_stats_rows)} rows)")
    print(f"  NGSL defs  : {ngsl_defs_headers} ({len(ngsl_defs_rows)} rows)")
    print(f"  NAWL stats : {nawl_stats_headers} ({len(nawl_stats_rows)} rows)")
    print(f"  NAWL defs  : {nawl_defs_headers} ({len(nawl_defs_rows)} rows)")

    # 3. Build NGSL definition lookup (Word -> definitionEn)
    nd_word_col = pick_col(ngsl_defs_headers, ["Word", "Lemma", "Meanings"]) or ngsl_defs_headers[0]
    nd_def_col = pick_col(ngsl_defs_headers, ["Definitions", "Definitons", "English Definition", "Definition"]) or ngsl_defs_headers[1]
    nd_pos_col = pick_col(ngsl_defs_headers, ["POS", "Part of Speech"])

    ngsl_defs_map: dict[str, tuple[str, str]] = {}
    for row in ngsl_defs_rows:
        key = normalize_key(row.get(nd_word_col))
        if not key:
            continue
        definition = row.get(nd_def_col, "").strip()
        pos = normalize_pos(row.get(nd_pos_col, "")) if nd_pos_col else ""
        if key not in ngsl_defs_map or (not ngsl_defs_map[key][0] and definition):
            ngsl_defs_map[key] = (definition, pos)

    # 4. Build NAWL definition lookup (Meanings -> (definitionEn, pos))
    aw_word_col = pick_col(nawl_defs_headers, ["Meanings", "Word", "Lemma"]) or nawl_defs_headers[0]
    aw_def_col = pick_col(nawl_defs_headers, ["English Definition", "Definitions", "Definitons", "Definition"]) or nawl_defs_headers[1]
    aw_pos_col = pick_col(nawl_defs_headers, ["POS", "Part of Speech"])

    nawl_defs_map: dict[str, tuple[str, str, str]] = {}
    nawl_defs_order: list[str] = []
    for row in nawl_defs_rows:
        word = normalize_word(row.get(aw_word_col))
        key = word.lower()
        if not key:
            continue
        definition = row.get(aw_def_col, "").strip()
        pos = normalize_pos(row.get(aw_pos_col, "")) if aw_pos_col else ""
        if key not in nawl_defs_map:
            nawl_defs_map[key] = (word, definition, pos)
            nawl_defs_order.append(key)

    # 5. Merge NGSL words (sorted by SFI Rank ascending)
    ns_word_col = pick_col(ngsl_stats_headers, ["Lemma", "Word"]) or ngsl_stats_headers[0]
    ns_rank_col = pick_col(ngsl_stats_headers, ["SFI Rank", "Rank"]) or ngsl_stats_headers[1]

    ngsl_parsed = []
    for idx, row in enumerate(ngsl_stats_rows, start=1):
        word = normalize_word(row.get(ns_word_col))
        if not word:
            continue
        try:
            rank = int(float(row.get(ns_rank_col, idx) or idx))
        except ValueError:
            rank = idx
        ngsl_parsed.append((rank, word))
    ngsl_parsed.sort(key=lambda pair: pair[0])

    new_items: list[dict] = []
    ngsl_counter = 1
    ngsl_added = 0
    ngsl_skipped = 0

    for rank, word in ngsl_parsed:
        key = word.lower()
        if key in seen_words:
            ngsl_skipped += 1
            continue
        definition, pos = ngsl_defs_map.get(key, ("", ""))
        # Handle spelling variance between stats ("email") and xlsx ("e-mail")
        if not definition and key == "email" and "e-mail" in ngsl_defs_map:
            definition, pos = ngsl_defs_map["e-mail"]

        item_id = f"v-ngsl-{ngsl_counter}"
        while item_id in seen_ids:
            ngsl_counter += 1
            item_id = f"v-ngsl-{ngsl_counter}"
        ngsl_counter += 1

        level = "Basic" if rank <= 1000 else "Intermediate"
        new_items.append(
            {
                "id": item_id,
                "word": word,
                "phonetic": "",
                "pos": pos,
                "level": level,
                "category": "General",
                "meaningId": "",
                "definitionEn": definition,
                "example": "",
                "exampleId": "",
                "synonyms": [],
            }
        )
        seen_words.add(key)
        seen_ids.add(item_id)
        ngsl_added += 1

    # 6. Merge NAWL words from NAWL_1.2_stats.csv + NAWL_1.2_with_en_definitions.csv
    as_word_col = pick_col(nawl_stats_headers, ["Word", "Lemma"]) or nawl_stats_headers[0]
    as_rank_col = pick_col(nawl_stats_headers, ["Rank", "SFI Rank"]) or nawl_stats_headers[1]

    nawl_parsed = []
    for idx, row in enumerate(nawl_stats_rows, start=1):
        word = normalize_word(row.get(as_word_col))
        if not word:
            continue
        try:
            rank = int(float(row.get(as_rank_col, idx) or idx))
        except ValueError:
            rank = idx
        nawl_parsed.append((rank, word))
    nawl_parsed.sort(key=lambda pair: pair[0])

    nawl_counter = 1
    nawl_added = 0
    nawl_skipped = 0

    def add_nawl_word(word: str, definition: str, pos: str) -> None:
        nonlocal nawl_counter, nawl_added, nawl_skipped
        key = word.lower()
        if not key or key in seen_words:
            nawl_skipped += 1
            return
        item_id = f"v-nawl-{nawl_counter}"
        while item_id in seen_ids:
            nawl_counter += 1
            item_id = f"v-nawl-{nawl_counter}"
        nawl_counter += 1

        new_items.append(
            {
                "id": item_id,
                "word": word,
                "phonetic": "",
                "pos": pos,
                "level": "TOEFL Prep",
                "category": "Academic",
                "meaningId": "",
                "definitionEn": definition,
                "example": "",
                "exampleId": "",
                "synonyms": [],
            }
        )
        seen_words.add(key)
        seen_ids.add(item_id)
        nawl_added += 1

    # First: all words from NAWL_1.2_stats.csv
    for _rank, word in nawl_parsed:
        key = word.lower()
        if key in nawl_defs_map:
            _, definition, pos = nawl_defs_map[key]
        elif key == "headquarters" and "headquarter" in nawl_defs_map:
            _, definition, pos = nawl_defs_map["headquarter"]
        elif key == "cheer" and "cheers" in nawl_defs_map:
            _, definition, pos = nawl_defs_map["cheers"]
        else:
            definition, pos = "", ""
        add_nawl_word(word, definition, pos)

    # Second: any remaining words only present in NAWL_1.2_with_en_definitions.csv
    for key in nawl_defs_order:
        word, definition, pos = nawl_defs_map[key]
        add_nawl_word(word, definition, pos)

    # 7. Save merged vocab.json
    merged = existing + new_items
    VOCAB_JSON.parent.mkdir(parents=True, exist_ok=True)
    with VOCAB_JSON.open("w", encoding="utf-8") as f:
        json.dump(merged, f, ensure_ascii=False, indent=2)
        f.write("\n")

    level_counts = Counter(item.get("level", "Unknown") for item in merged)
    print("\nMerge Summary:")
    print(f"  NGSL added  : {ngsl_added} (skipped duplicates: {ngsl_skipped})")
    print(f"  NAWL added  : {nawl_added} (skipped duplicates: {nawl_skipped})")
    print(f"  Total before: {len(existing)}")
    print(f"  Total after : {len(merged)}")
    print("Counts by level:")
    for lv in ("Basic", "Intermediate", "TOEFL Prep"):
        print(f"  - {lv}: {level_counts.get(lv, 0)}")


if __name__ == "__main__":
    main()
