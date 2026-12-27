/* ==========================================================================
   LinguaFlow - Skill-Based Quiz Engine (Longman TOEFL 2001)
   - Structure Part A (Sentence Completion) & Part B (Error Recognition)
   - Listening Skill AI Generator (Part A, B, C)
   - Progress storage in localStorage (`toefl_progress`)
   - Quiz caching in localStorage (`toefl_quiz_{skillId}`)
   ========================================================================== */

const GEMINI_QUIZ_MODEL = "gemini-3.5-flash-lite";

function getQuizApiKey(explicitKey) {
  if (explicitKey && String(explicitKey).trim()) return String(explicitKey).trim();
  if (window.AppConfig && typeof window.AppConfig.getApiKey === "function") {
    return window.AppConfig.getApiKey();
  }
  return "";
}

function getAllSkillProgress() {
  try {
    return JSON.parse(localStorage.getItem("toefl_progress") || "{}");
  } catch (_) {
    return {};
  }
}

function markSkillLearning(skillId) {
  if (!skillId) return null;
  const progress = getAllSkillProgress();
  const prev = progress[skillId];
  if (prev && (prev.status === "mastered" || prev.status === "learning")) {
    return prev;
  }
  progress[skillId] = {
    status: "learning",
    bestScore: 0,
    attempts: 0,
    lastUpdated: new Date().toISOString()
  };
  localStorage.setItem("toefl_progress", JSON.stringify(progress));
  return progress[skillId];
}

function getCachedSkillQuiz(skillId) {
  try {
    const raw = localStorage.getItem(`toefl_quiz_${skillId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    if (parsed && Array.isArray(parsed.questions) && parsed.questions.length > 0) return parsed.questions;
    return null;
  } catch (_) {
    return null;
  }
}

function normalizeQuizQuestions(rawList, part) {
  const arr = Array.isArray(rawList)
    ? rawList
    : rawList && Array.isArray(rawList.questions)
      ? rawList.questions
      : [];

  return arr
    .map((q, idx) => {
      if (!q || typeof q !== "object") return null;
      const question = String(q.sentence || q.question || "").trim();
      const options = Array.isArray(q.options) ? q.options.slice(0, 4).map((o) => String(o || "").trim()) : [];
      if (!question || options.length < 4) return null;

      let correctIndex = Number.isInteger(q.correctIndex)
        ? q.correctIndex
        : Number.isInteger(q.answer)
          ? q.answer
          : 0;
      if (typeof q.answer === "string" && /^[A-D]$/i.test(q.answer.trim())) {
        correctIndex = q.answer.trim().toUpperCase().charCodeAt(0) - 65;
      }
      correctIndex = Math.max(0, Math.min(3, correctIndex));

      return {
        number: idx + 1,
        part: part === "B" ? "B" : "A",
        sentence: question,
        options,
        correctIndex,
        explanation: String(q.explanation || "").trim()
      };
    })
    .filter(Boolean);
}

function buildQuizPrompt(skill, part = "A") {
  const focus = (skill.quizConfig && skill.quizConfig.focus) || skill.title;
  const formulasText = Array.isArray(skill.formulas) ? skill.formulas.join(" | ") : (skill.formula || "");
  const trapsText = Array.isArray(skill.traps) ? skill.traps.join(" | ") : "";
  const count = (skill.quizConfig && skill.quizConfig.questionCount) || 10;

  if (String(part).toUpperCase() === "B") {
    return `Anda adalah pembuat soal resmi TOEFL ITP Structure & Written Expression (Longman Complete Course).
Buatkan TEPAT ${count} soal **Part B: Error Recognition (Written Expression)** untuk melatih:
- Skill ${skill.number}: ${skill.title}
- Ringkasan: ${skill.summary || ""}
- Rumus: ${formulasText}
- Jebakan umum: ${trapsText}
- Fokus latihan: ${focus}

ATURAN WAJIB:
1. Setiap kalimat WAJIB berbahasa Inggris akademik standar ETS dan menyertakan tepat 4 bagian bertanda kurung siku: [A] frasa, [B] frasa, [C] frasa, dan [D] frasa.
2. Tepat SATU bagian yang salah secara tata bahasa sesuai Skill ${skill.number}, sementara 3 bagian lain benar.
3. Array "options" harus berisi 4 string yang persis menyalin penanda "[A] ...", "[B] ...", "[C] ...", "[D] ...".
4. "correctIndex" adalah integer 0–3 (0=A, 1=B, 2=C, 3=D) yang tersebar merata (jangan selalu di indeks 0).
5. "explanation" wajib dalam **Bahasa Indonesia** yang jelas: sebutkan bagian yang salah, mengapa salah, dan apa bentuk perbaikannya.

Kembalikan HANYA JSON array valid tanpa markdown/teks pengantar:
[
  {
    "sentence": "Contoh kalimat lengkap dengan [A] frasa satu, [B] frasa dua, [C] frasa tiga, and [D] frasa empat.",
    "options": ["[A] frasa satu", "[B] frasa dua", "[C] frasa tiga", "[D] frasa empat"],
    "correctIndex": 2,
    "explanation": "Penjelasan bahasa Indonesia singkat & jelas beserta koreksinya."
  }
]`;
  }

  return `Anda adalah pembuat soal resmi TOEFL ITP Structure (Longman Complete Course).
Buatkan TEPAT ${count} soal **Part A: Sentence Completion** untuk melatih:
- Skill ${skill.number}: ${skill.title}
- Ringkasan: ${skill.summary || ""}
- Rumus: ${formulasText}
- Jebakan umum: ${trapsText}
- Fokus latihan: ${focus}

ATURAN WAJIB:
1. Setiap kalimat WAJIB berbahasa Inggris akademik standar ETS dengan tepat satu bagian rumpang tertulis "____".
2. Keempat opsi A–D harus sangat masuk akal secara struktur (pengecoh khas TOEFL, bukan opsi asal-asalan).
3. "correctIndex" adalah integer 0–3 (0=A, 1=B, 2=C, 3=D) yang tersebar merata (jangan selalu di indeks 0).
4. "explanation" wajib dalam **Bahasa Indonesia** yang menjelaskan rumus Skill ${skill.number}, alasan jawaban benar, dan alasan pengecoh salah.

Kembalikan HANYA JSON array valid tanpa markdown/teks pengantar:
[
  {
    "sentence": "Academic sentence with a blank ____ right here.",
    "options": ["opsi A", "opsi B", "opsi C", "opsi D"],
    "correctIndex": 1,
    "explanation": "Penjelasan bahasa Indonesia singkat & jelas."
  }
]`;
}

// 1. Panggil Gemini API untuk 10 soal berdasarkan skill yang sedang dibuka
async function generateSkillQuiz(skill, part = "A", apiKey, forceRefresh = false) {
  const cacheKey = `toefl_quiz_${skill.id}`;
  if (!forceRefresh) {
    const cached = getCachedSkillQuiz(skill.id);
    if (cached && cached.length > 0) return cached;
  }

  const key = getQuizApiKey(apiKey);
  if (!key) {
    throw new Error("API Key Gemini belum diisi. Buka Pengaturan untuk memasukkan API Key.");
  }

  const prompt = buildQuizPrompt(skill, part);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_QUIZ_MODEL}:generateContent?key=${encodeURIComponent(key)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.7,
        responseMimeType: "application/json"
      }
    })
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errJson = await response.json();
      if (errJson && errJson.error && errJson.error.message) detail = errJson.error.message;
    } catch (_) {}
    throw new Error(`Gagal mengambil soal dari Gemini API: ${detail}`);
  }

  const data = await response.json();
  const rawText =
    data &&
    data.candidates &&
    data.candidates[0] &&
    data.candidates[0].content &&
    data.candidates[0].content.parts &&
    data.candidates[0].content.parts[0] &&
    data.candidates[0].content.parts[0].text;

  if (!rawText) throw new Error("Respons Gemini kosong. Silakan coba lagi.");

  let parsed;
  try {
    parsed = window.AppConfig && window.AppConfig.extractJsonArray
      ? window.AppConfig.extractJsonArray(rawText)
      : JSON.parse(rawText);
  } catch (_) {
    parsed = JSON.parse(rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim());
  }

  const quizData = normalizeQuizQuestions(parsed, part);
  if (!quizData.length) {
    throw new Error("Format soal dari Gemini tidak valid. Klik Generate 10 Soal Baru untuk mencoba lagi.");
  }

  // Simpan ke cache agar tidak perlu generate ulang kalau user refresh
  localStorage.setItem(cacheKey, JSON.stringify(quizData));
  return quizData;
}

// 2. Simpan progres penguasaan skill untuk Peta Alur Belajar
function saveSkillProgress(skillId, score, total = 10, passingScore = 7) {
  const progress = getAllSkillProgress();
  const prev = progress[skillId] || { status: "learning", bestScore: 0, attempts: 0 };

  const passed = score >= passingScore;
  progress[skillId] = {
    status: passed || prev.status === "mastered" ? "mastered" : "learning",
    bestScore: Math.max(prev.bestScore || 0, score),
    attempts: (prev.attempts || 0) + 1,
    total,
    lastUpdated: new Date().toISOString()
  };

  localStorage.setItem("toefl_progress", JSON.stringify(progress));
  return progress[skillId];
}

// 3. Generate soal Listening baru via Gemini 2.5 Flash per skill
async function generateListeningQuizForSkill(skill, part = "A", apiKey) {
  const key = getQuizApiKey(apiKey);
  if (!key) {
    throw new Error("API Key Gemini belum diisi. Buka Pengaturan untuk memasukkan API Key.");
  }

  const partGuide =
    part === "C"
      ? `Part C (Long Talk): buat monolog akademik singkat 3-5 kalimat oleh 1 speaker bernama "narrator".`
      : part === "B"
        ? `Part B (Long Conversation): buat dialog kampus 4-6 giliran bicara antara "man" dan "woman".`
        : `Part A (Short Dialogue): buat dialog singkat 2 baris antara "man" dan "woman" (baris kedua berisi petunjuk utama sesuai skill).`;

  const prompt = `Anda adalah pembuat soal TOEFL ITP Listening Comprehension (Longman Complete Course).
Buatkan 1 soal BARU untuk melatih:
- Skill ${skill.number}: ${skill.title}
- Tagline: ${skill.tagline || ""}
- Ringkasan: ${skill.summary || ""}
- Formula: ${skill.formula || ""}
- Format: ${partGuide}

Kembalikan HANYA 1 objek JSON valid tanpa markdown:
{
  "script": [
    { "speaker": "man", "text": "..." },
    { "speaker": "woman", "text": "..." }
  ],
  "question": "Pertanyaan TOEFL bahasa Inggris",
  "options": ["opsi A", "opsi B", "opsi C", "opsi D"],
  "correctIndex": 2,
  "explanation": "Penjelasan dalam Bahasa Indonesia mengapa jawaban benar tepat dan pengecoh salah."
}
Catatan: nilai "speaker" HANYA boleh "man", "woman", atau "narrator".`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_QUIZ_MODEL}:generateContent?key=${encodeURIComponent(key)}`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.8,
        responseMimeType: "application/json"
      }
    })
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errJson = await response.json();
      if (errJson && errJson.error && errJson.error.message) detail = errJson.error.message;
    } catch (_) {}
    throw new Error(`Gagal membuat soal Listening AI: ${detail}`);
  }

  const data = await response.json();
  const rawText =
    data &&
    data.candidates &&
    data.candidates[0] &&
    data.candidates[0].content &&
    data.candidates[0].content.parts &&
    data.candidates[0].content.parts[0] &&
    data.candidates[0].content.parts[0].text;

  if (!rawText) throw new Error("Respons AI kosong.");

  const parsed = window.AppConfig && window.AppConfig.extractJsonObject
    ? window.AppConfig.extractJsonObject(rawText)
    : JSON.parse(rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim());

  if (!parsed || !Array.isArray(parsed.script) || !Array.isArray(parsed.options) || parsed.options.length < 4) {
    throw new Error("Format soal Listening AI tidak valid.");
  }

  const item = {
    script: parsed.script.map((s) => ({
      speaker: ["man", "woman", "narrator"].includes(String(s.speaker || "").toLowerCase())
        ? String(s.speaker).toLowerCase()
        : "narrator",
      text: String(s.text || "").trim()
    })),
    question: String(parsed.question || "").trim(),
    options: parsed.options.slice(0, 4).map((o) => String(o || "").trim()),
    correctIndex: Math.max(0, Math.min(3, Number(parsed.correctIndex) || 0)),
    explanation: String(parsed.explanation || "").trim(),
    isAi: true
  };

  // Simpan soal AI terbaru di localStorage agar tidak hilang saat refresh
  try {
    const cacheKey = `toefl_lis_quiz_${skill.id}`;
    const prev = JSON.parse(localStorage.getItem(cacheKey) || "[]");
    const next = Array.isArray(prev) ? [item, ...prev].slice(0, 10) : [item];
    localStorage.setItem(cacheKey, JSON.stringify(next));
  } catch (_) {}

  return item;
}

function getCachedListeningAiQuizzes(skillId) {
  try {
    const raw = localStorage.getItem(`toefl_lis_quiz_${skillId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

window.SkillQuiz = {
  MODEL: GEMINI_QUIZ_MODEL,
  buildQuizPrompt,
  generateSkillQuiz,
  getCachedSkillQuiz,
  saveSkillProgress,
  markSkillLearning,
  getAllSkillProgress,
  generateListeningQuizForSkill,
  getCachedListeningAiQuizzes
};
