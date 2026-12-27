/* ==========================================================================
   LinguaFlow - Configuration & Safe Storage Helpers
   ========================================================================== */
(function (global) {
  'use strict';

  const STORAGE_KEYS = {
    SETTINGS: 'linguaflow_settings_v1',
    PROGRESS: 'linguaflow_progress_v1',
    CUSTOM_DATA: 'linguaflow_custom_data_v1',
    VOCAB_STATE: 'linguaflow_vocab_state_v1',
    VOCAB_ENRICH: 'linguaflow_vocab_enrich_v1',
    WRITING_DRAFTS: 'linguaflow_writing_drafts_v1',
    DAILY_MISSION: 'linguaflow_daily_mission_v1',
    ERROR_LOG: 'linguaflow_error_log_v1',
    LEARN_STATE: 'linguaflow_learn_state_v1',
    STREAK_STATE: 'linguaflow_streak_v1',
    BADGES: 'linguaflow_badges_v1',
    TOEFL_PROGRESS: 'toefl_progress'
  };

  const GEMINI_MODELS = [
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Direkomendasikan)' },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Cepat & Hemat Kuota)' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Seimbang)' },
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Pintar & Gratis)' }
  ];

  const DEFAULT_SETTINGS = {
    apiKey: '',
    model: 'gemini-2.5-flash',
    defaultLevel: 'all',
    voiceName: '',
    speechRate: 0.95,
    theme: 'light',
    soundEffects: true
  };

  const LEVEL_INFO = {
    all: { label: 'Semua Level', short: 'Semua', badgeClass: 'badge-neutral' },
    Basic: { label: 'Basic (A1–A2)', short: 'Basic', badgeClass: 'badge-basic' },
    Intermediate: { label: 'Intermediate (B1–B2)', short: 'Intermediate', badgeClass: 'badge-intermediate' },
    'TOEFL Prep': { label: 'TOEFL Prep (C1)', short: 'TOEFL Prep', badgeClass: 'badge-toefl' }
  };

  const MODULE_META = {
    learn: { id: 'learn', label: 'Konsep Harian', short: 'Learn', icon: 'compass' },
    vocabulary: { id: 'vocabulary', label: 'Kosakata', short: 'Kata', icon: 'book' },
    reading: { id: 'reading', label: 'Reading & Grammar', short: 'Reading', icon: 'file-text' },
    listening: { id: 'listening', label: 'Listening', short: 'Listen', icon: 'headphones' },
    speaking: { id: 'speaking', label: 'Speaking', short: 'Speak', icon: 'mic' },
    writing: { id: 'writing', label: 'Writing', short: 'Write', icon: 'pen-tool' }
  };

  const MISSION_TARGETS = {
    vocab: 10,
    quiz: 10,
    learn: 1,
    listening: 5,
    speaking: 5,
    writing: 2
  };

  const XP_RULES = {
    VOCAB_MASTER: 15,
    QUIZ_CORRECT: 20,
    QUIZ_ATTEMPT: 5,
    LEARN_COMPLETE: 25,
    LISTENING_CORRECT: 25,
    SPEAKING_GOOD: 25,
    SPEAKING_TRY: 10,
    WRITING_SUBMIT: 30,
    AI_GENERATE: 15,
    STREAK_MINIMAL_BONUS: 50,
    MISSION_FULL_BONUS: 120
  };

  const BADGE_DEFS = [
    { id: 'first-flame', icon: '🔥', title: 'Api Pertama', desc: 'Aktifkan Streak Minimal harian pertamamu.' },
    { id: 'flame-7', icon: '🔥', title: 'Konsisten 7 Hari', desc: 'Capai Streak Minimal 7 hari berturut-turut.' },
    { id: 'blue-flame-1', icon: '💎', title: 'Api Biru Pertama', desc: 'Selesaikan Misi Penuh (6/6) dalam satu hari.' },
    { id: 'blue-flame-7', icon: '⚡', title: 'Pejuang Api Biru', desc: 'Capai Misi Penuh (6/6) selama 7 hari beruntun.' },
    { id: 'day-30', icon: '📘', title: 'Lulus Foundation', desc: 'Selesaikan materi konsep hingga Day 30.' },
    { id: 'day-60', icon: '🎯', title: 'Ahli Strategi', desc: 'Selesaikan materi konsep hingga Day 60.' },
    { id: 'day-90-grad', icon: '🎓', title: 'Lulusan Day 90', desc: 'Tamatkan kurikulum 90 hari TOEFL ITP + iBT.' },
    { id: 'infinite-master', icon: '∞', title: 'Infinite Master', desc: 'Aktifkan mode Infinite Mastery dan selesaikan review Error Log.' }
  ];

  const RANK_TITLES = [
    { minXp: 0, title: 'Pemula Semangat' },
    { minXp: 150, title: 'Penjelajah Kata' },
    { minXp: 400, title: 'Pembelajar Aktif' },
    { minXp: 800, title: 'Komunikator Andal' },
    { minXp: 1400, title: 'Pejuang TOEFL' },
    { minXp: 2200, title: 'Master Bahasa Inggris' }
  ];

  function safeStorageGet(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw === null || raw === undefined) return fallback;
      return JSON.parse(raw);
    } catch (err) {
      return fallback;
    }
  }

  function safeStorageSet(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      return false;
    }
  }

  function getSettings() {
    const saved = safeStorageGet(STORAGE_KEYS.SETTINGS, {});
    return Object.assign({}, DEFAULT_SETTINGS, saved || {});
  }

  function saveSettings(partial) {
    const next = Object.assign({}, getSettings(), partial || {});
    safeStorageSet(STORAGE_KEYS.SETTINGS, next);
    return next;
  }

  function getApiKey() {
    const s = getSettings();
    return (s && s.apiKey ? String(s.apiKey) : '').trim();
  }

  function getRankForXp(xp) {
    let current = RANK_TITLES[0];
    let next = RANK_TITLES[1] || null;
    for (let i = 0; i < RANK_TITLES.length; i++) {
      if (xp >= RANK_TITLES[i].minXp) {
        current = RANK_TITLES[i];
        next = RANK_TITLES[i + 1] || null;
      }
    }
    const base = current.minXp;
    const target = next ? next.minXp : current.minXp + 500;
    const progress = next ? Math.min(100, Math.round(((xp - base) / (target - base)) * 100)) : 100;
    return {
      title: current.title,
      nextTitle: next ? next.title : 'Level Tertinggi',
      xpInTier: xp - base,
      tierGoal: target - base,
      percent: progress,
      levelNumber: RANK_TITLES.indexOf(current) + 1
    };
  }

  function getGeminiEndpoint(model, apiKey) {
    const safeModel = encodeURIComponent(model || DEFAULT_SETTINGS.model);
    const safeKey = encodeURIComponent((apiKey || '').trim());
    return `https://generativelanguage.googleapis.com/v1beta/models/${safeModel}:generateContent?key=${safeKey}`;
  }

  const ETS_SYSTEM_INSTRUCTION = `Anda adalah Senior Assessment Developer & Psychometrician resmi bergaya ETS (Educational Testing Service) yang menyusun soal TOEFL ITP + TOEFL iBT tingkat universitas serta wawancara beasiswa LPDP untuk pembelajar Indonesia.

STANDAR KUALITAS WAJIB (BENCHMARK ETS):
1. Gaya Bahasa & Kepadatan Kalimat:
   - Gunakan register akademik autentik Amerika Utara (sains alam, geologi, ekologi, ekonomi perilaku, sejarah seni, astronomi, kebijakan publik, psikologi kognitif).
   - Kepadatan kalimat harus setara soal resmi ETS: klausa bertingkat (subordinate/reduced clauses), appositive panjang, nominalisasi akademik, dan kosakata tingkat NAWL/AWL (mis. mitigate, corroborate, proliferation, ambiguous, anomaly, resilient).
2. Kualitas Pengecoh (Distractor A/B/C/D) — KRITIS:
   - DILARANG membuat opsi konyol, jelas salah, atau terlalu jauh dari topik.
   - Keempat opsi A/B/C/D HARUS sangat mirip panjang kata, struktur gramatikal, register akademik, maupun kedekatan makna.
   - Setiap pengecoh harus merepresentasikan kesalahan kognitif spesifik peserta tes: mis. distorsi ekstrem (always/never/exclusively), half-truth (benar sebagian tapi salah relasi sebab-akibat), out-of-scope yang terdengar ilmiah, word-echo trap (mengulang kata kunci dari teks/audio dengan makna berbeda), atau kesalahan tata bahasa tipis.
3. Jebakan Khas TOEFL ITP Written Expression:
   - Wajib menyertakan format "[A] frasa", "[B] frasa", "[C] frasa", "[D] frasa" di dalam kalimat dan tepat SATU bagian salah.
   - Variasikan jebakan klasik ETS: Subject-Verb Agreement yang dipisahkan prepositional phrase panjang, Parallel Structure (not only... but also / both... and), Word Form (noun vs adjective vs adverb), Reduced Adjective/Adverb Clause (active -ing vs passive -ed), Tense Sequence (by the time + V2 → had + V3), Preposition Redundancy (despite of, discuss about), Double Comparative (the higher... the more...), atau korelatif neither...nor.
4. Standar Listening (Part A ITP & Academic Talk iBT):
   - Short Conversation (Part A): dialog 2 baris cepat antar mahasiswa/staf kampus. Speaker B WAJIB menggunakan idiom natural Amerika, understatement, inversi pengandaian, atau implikasi pragmatis (mis. "cut my losses", "tell me about it", "don't hold your breath", "I'll say", "had I known"). Jawaban benar harus berupa parafrase makna tersirat, BUKAN pengulangan kata harfiah; pengecoh harus memanfaatkan echo bunyi/kata yang mirip.
   - Academic Talk (iBT): monolog dosen 4–6 kalimat dengan penanda wacana autentik ("Now, keep in mind—", "Wait a second, actually—", "Interestingly enough—", "Take X, for example—") yang menguji Function, Attitude, Inference, atau Cause-Effect.
5. Standar Speaking (iBT & LPDP):
   - Kombinasikan kalimat akademik TOEFL iBT (Task 1 Independent / Task 2 Campus / Task 3-4 Summary) dan pertanyaan wawancara beasiswa LPDP (rencana kontribusi bagi Indonesia, kepemimpinan STAR, urgensi riset/studi).
6. Standar Writing:
   - Variasikan antara latihan presisi pendek (Paraphrase & Grammar: sentence combining, reduced clause, conciseness repair) dan esai akademik / TOEFL Integrated Writing (kontras poin Reading vs Lecturer).
7. Kepatuhan Format & Akurasi:
   - Pastikan jawaban benar TIDAK ambigu (hanya tepat 1 opsi benar secara mutlak) dan "explanation" dalam Bahasa Indonesia mengupas secara tajam mengapa jawaban benar tepat DAN mengapa jebakan pengecoh salah.
   - Sebarkan indeks "answer" secara merata antara 0, 1, 2, dan 3 (jangan selalu menaruh jawaban benar di indeks 0).`;

  function buildGenerationPrompt(moduleId, level, count, topic) {
    const topicLine = topic && topic.trim()
      ? `Fokus topik: "${topic.trim()}".`
      : 'Gunakan topik akademik beragam standar ETS (biologi, geologi, astronomi, ekonomi perilaku, sejarah, kebijakan publik, kehidupan kampus, atau wawancara LPDP untuk Speaking).';
    const levelGuide = level === 'Basic'
      ? 'Basic (CEFR A2 - Foundation TOEFL): struktur kalimat bersih & akademik ringan, namun tetap dengan pengecoh gramatikal yang logis.'
      : level === 'Intermediate'
        ? 'Intermediate (CEFR B2 - Target ITP 500-540): klausa majemuk, phrasal verbs, idiom kampus umum, dan pengecoh A/B/C/D yang sangat mirip.'
        : 'TOEFL Prep (CEFR C1 - Benchmark Resmi ETS ITP 580-650+ / iBT 95-115+): bahasa akademik padat, idiom natural Part A, jebakan Written Expression klasik, dan pengecoh sangat halus.';

    const schemas = {
      vocabulary: `Kembalikan JSON array berisi tepat ${count} objek kosakata akademik (prioritas NAWL/AWL) dengan skema:
[
  {
    "word": "kata akademik bahasa Inggris (unik)",
    "phonetic": "/IPA/",
    "pos": "noun|verb|adjective|adverb|phrase",
    "level": "${level}",
    "category": "Academic|Science|Economics|Ecology|Research",
    "meaningId": "arti bahasa Indonesia akademik yang presisi",
    "definitionEn": "definisi ringkas setara kamus akademik bahasa Inggris",
    "example": "1 kalimat akademik padat setara bacaan TOEFL",
    "exampleId": "terjemahan contoh ke bahasa Indonesia",
    "synonyms": ["sinonimAkademik1", "sinonimAkademik2"]
  }
]`,
      reading: `Kembalikan JSON array berisi tepat ${count} objek soal pilihan ganda gabungan Reading Comprehension, Structure (rumpang _____), dan Written Expression ITP (format [A] ... [B] ... [C] ... [D] ...). Usahakan komposisi seimbang di antara ketiga tipe tersebut! Skema:
[
  {
    "level": "${level}",
    "type": "Reading Comprehension|Structure|Written Expression",
    "passage": "teks akademik 3-5 kalimat padat jika Reading Comprehension, atau string kosong jika Structure/Written Expression",
    "question": "pertanyaan ETS (Inference/Vocab/Rhetorical Purpose/NOT-EXCEPT), atau kalimat rumpang (_____), atau kalimat Written Expression lengkap bertanda [A] ... [B] ... [C] ... [D] ...",
    "options": ["opsi A sangat mirip", "opsi B sangat mirip", "opsi C sangat mirip", "opsi D sangat mirip"],
    "answer": 2,
    "explanation": "analisis tajam Bahasa Indonesia: aturan grammar/bukti teks, mengapa jawaban benar tepat, dan mengapa jebakan pengecoh salah"
  }
]
Catatan untuk Written Expression: keempat opsi di array "options" harus persis menyalin penanda seperti "[A] frasa", "[B] frasa", "[C] frasa", "[D] frasa" dari kalimat "question".`,
      listening: `Kembalikan JSON array berisi tepat ${count} objek latihan Listening gabungan "Short Conversation (Part A)" (ITP dengan idiom natural & makna tersirat) dan "Academic Talk (iBT)" (kuliah mini ber-discourse marker). Skema:
[
  {
    "level": "${level}",
    "title": "judul akademik/kampus singkat",
    "category": "Short Conversation (Part A)|Academic Talk (iBT)",
    "transcript": "Untuk Part A: 'Speaker A: ... Speaker B: ...' (Speaker B wajib pakai idiom/implikasi natural). Untuk Academic Talk: monolog 'Speaker A: ...' 4-6 kalimat lengkap dengan penanda wacana dosen.",
    "question": "pertanyaan inferensi, implikasi idiom, function, atau attitude dalam bahasa Inggris",
    "options": ["opsi A mirip", "opsi B mirip", "opsi C mirip", "opsi D mirip"],
    "answer": 1,
    "explanation": "penjelasan Bahasa Indonesia termasuk arti idiom/penanda wacana dan mengapa pengecoh menjebak",
    "tip": "strategi ETS Listening spesifik dalam Bahasa Indonesia"
  }
]`,
      speaking: `Kembalikan JSON array berisi tepat ${count} objek latihan Speaking gabungan TOEFL iBT & Wawancara Beasiswa LPDP dengan skema:
[
  {
    "level": "${level}",
    "scenario": "TOEFL iBT Speaking (Task 1)|TOEFL iBT Speaking (Task 2)|TOEFL iBT Speaking (Task 3/4)|Wawancara Beasiswa LPDP",
    "phrase": "respons akademik/model sentence berstandar tinggi (14-26 kata, menggunakan klausa padat, verb akademik seperti refutes/mitigates/bridge/collaborate)",
    "phonetic": "/IPA frasa kunci & intonasi utama/",
    "meaningId": "terjemahan natural ke Bahasa Indonesia",
    "tip": "tips struktur argumen (mis. STAR untuk LPDP / framing Task iBT) serta pelafalan/penekanan kata dalam Bahasa Indonesia"
  }
]`,
      writing: `Kembalikan JSON array berisi tepat ${count} objek latihan Writing (kombinasi "Paraphrase & Grammar" pendek DAN "Integrated Writing" atau "TOEFL Essay"). Skema:
[
  {
    "level": "${level}",
    "type": "Paraphrase & Grammar|Integrated Writing|TOEFL Essay",
    "title": "judul tugas spesifik",
    "prompt": "instruksi tajam. Untuk Integrated Writing, sertakan ringkasan '[Reading]: ...' dan '[Lecturer]: ...' yang saling membantah. Untuk Paraphrase & Grammar, sertakan kalimat asli bermasalah/sederhana untuk diperbaiki.",
    "minWords": 15,
    "maxWords": 230,
    "keywords": ["kataAkademik1", "kataAkademik2", "kataAkademik3", "kataAkademik4"],
    "starter": "kalimat pembuka akademik opsional",
    "sampleAnswer": "contoh jawaban ideal berstandar skor 5/5 ETS"
  }
]`
    };

    return `Buat tepat ${count} item latihan BARU untuk modul "${moduleId}".
Tingkat kesulitan: ${levelGuide}
${topicLine}
${schemas[moduleId] || schemas.vocabulary}

PENTING:
- Kembalikan HANYA JSON array yang valid tanpa teks pengantar, penjelasan luar, atau markdown.
- Pastikan indeks "answer" valid (integer 0–3 untuk A–D) dan tersebar acak/merata.
- Pastikan setiap distractor sangat masuk akal secara grammar & makna (benchmark ETS sejati).`;
  }

  function buildWritingEvalPrompt(item, text) {
    return `Evaluasi tulisan siswa berdasarkan rubrik resmi ETS TOEFL Writing (benchmark akademik universitas).
Jenis tugas: ${item.type || 'Writing'} | Judul: ${item.title} | Level: ${item.level}
Instruksi soal: ${item.prompt}
Tulisan siswa:
"""${text}"""

Berikan evaluasi ringkas namun tajam dalam Bahasa Indonesia (teks rapi tanpa markdown rumit):
1. Estimasi Skor ETS (0–100 dan padanan skala iBT 0–5 / ITP TWE 1–6)
2. Kekuatan Utama (struktur klausa, kejelasan ide, kohesi)
3. Koreksi Grammar, Word Form & Presisi Akademik (format: "sebelum" -> "sesudah" + alasan ETS singkat)
4. Evaluasi Parafrase/Akurasi Konten (jika Integrated/Paraphrase)
5. Revisi Ringkas Berstandar Skor Tinggi (1 paragraf atau kalimat hasil polesan).`;
  }

  function buildWritingChecklistEvalPrompt(promptText, essayText) {
    return `Anda adalah pengajar TOEFL Writing bergaya Longman Complete Course (Deborah Phillips).
Evaluasi esai siswa berikut dalam Bahasa Indonesia yang jelas, terstruktur, dan mudah dipelajari berdasarkan checklist **Skills 7 & 8**:

Topik / Prompt Esai:
"""${promptText}"""

Esai Siswa:
"""${essayText}"""

Gunakan format evaluasi berikut (teks rapi, boleh gunakan heading singkat):
1. Estimasi Skor (skala 1–6 TWE / 0–100) + ringkasan umum.
2. Evaluasi Struktur Kalimat — Skill 7 (7A Simple, 7B Compound/FANBOYS, 7C Complex):
   - Cek variasi kalimat, comma splice, atau sentence fragment.
3. Evaluasi Grammar & Written Expression — Skill 8 (8A–8F):
   - 8A (Subject-Verb Agreement & Parallel Structure)
   - 8B (Verb Forms & Konsistensi Tenses)
   - 8C–8F (Nouns singular/plural, Pronouns, Adjectives/Adverbs, Artikel/Preposisi/Spelling)
4. Daftar Koreksi Konkret (minimal 3 contoh jika ada kesalahan, format: "kalimat/frasa asli" -> "perbaikan" + alasan singkat).
5. Saran Perbaikan & Revisi Paragraf Terbaik (1 paragraf contoh hasil polesan dari ide siswa).`;
  }

  function buildVocabEnrichPrompt(item) {
    const levelLabel = item.level || 'TOEFL Prep';
    const defHint = item.definitionEn ? `Definisi referensi: "${item.definitionEn}".` : '';
    const meanHint = item.meaningId && String(item.meaningId).trim() ? `Arti Indonesia sudah ada (pertahankan): "${item.meaningId}".` : '';
    const posHint = item.pos ? `Kelas kata: ${item.pos}.` : '';
    return `Lengkapi data flashcard kosakata bahasa Inggris berikut untuk pembelajar Indonesia (level ${levelLabel}).
Kata: "${item.word}"
${posHint}
${defHint}
${meanHint}

Kembalikan HANYA 1 objek JSON valid tanpa teks pengantar/markdown:
{
  "word": "${item.word}",
  "phonetic": "/IPA akurat/",
  "pos": "noun|verb|adjective|adverb|phrase",
  "meaningId": "arti bahasa Indonesia yang presisi dan ringkas",
  "definitionEn": "definisi singkat akademik bahasa Inggris",
  "example": "1 kalimat contoh natural akademik setara konteks TOEFL yang memakai kata ini",
  "exampleId": "terjemahan natural contoh kalimat ke Bahasa Indonesia",
  "synonyms": ["sinonim1", "sinonim2", "sinonim3"]
}

WAJIB:
- Field "example" TIDAK BOLEH kosong.
- Field "synonyms" wajib berupa array berisi 2 sampai 4 sinonim bahasa Inggris yang valid (bukan "-").`;
  }

  function extractJsonArray(rawText) {
    if (!rawText || typeof rawText !== 'string') {
      throw new Error('Respons AI kosong.');
    }
    let cleaned = rawText.trim();
    // Strip markdown code fences if present
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    try {
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && typeof parsed === 'object') {
        const values = Object.values(parsed);
        const firstArray = values.find(Array.isArray);
        if (firstArray) return firstArray;
      }
    } catch (_) {
      // Fallback: slice first [ to last ]
      const start = cleaned.indexOf('[');
      const end = cleaned.lastIndexOf(']');
      if (start !== -1 && end > start) {
        return JSON.parse(cleaned.slice(start, end + 1));
      }
    }
    throw new Error('Format JSON dari AI tidak dapat dibaca. Coba ulangi.');
  }

  function extractJsonObject(rawText) {
    if (!rawText || typeof rawText !== 'string') {
      throw new Error('Respons AI kosong.');
    }
    let cleaned = rawText.trim();
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    try {
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch (_) {
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      if (start !== -1 && end > start) {
        return JSON.parse(cleaned.slice(start, end + 1));
      }
    }
    throw new Error('Format objek JSON dari AI tidak dapat dibaca.');
  }

  global.AppConfig = {
    APP_NAME: 'LinguaFlow',
    APP_VERSION: '2.0.0',
    STORAGE_KEYS,
    GEMINI_MODELS,
    DEFAULT_SETTINGS,
    LEVEL_INFO,
    MODULE_META,
    MISSION_TARGETS,
    XP_RULES,
    BADGE_DEFS,
    ETS_SYSTEM_INSTRUCTION,
    safeStorageGet,
    safeStorageSet,
    getSettings,
    saveSettings,
    getApiKey,
    getRankForXp,
    getGeminiEndpoint,
    buildGenerationPrompt,
    buildWritingEvalPrompt,
    buildWritingChecklistEvalPrompt,
    buildVocabEnrichPrompt,
    extractJsonArray,
    extractJsonObject
  };
})(window);
