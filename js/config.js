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
    WRITING_DRAFTS: 'linguaflow_writing_drafts_v1'
  };

  const GEMINI_MODELS = [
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
    vocabulary: { id: 'vocabulary', label: 'Kosakata', short: 'Kata', icon: 'book' },
    reading: { id: 'reading', label: 'Reading & Grammar', short: 'Reading', icon: 'file-text' },
    listening: { id: 'listening', label: 'Listening', short: 'Listen', icon: 'headphones' },
    speaking: { id: 'speaking', label: 'Speaking', short: 'Speak', icon: 'mic' },
    writing: { id: 'writing', label: 'Writing', short: 'Write', icon: 'pen-tool' }
  };

  const XP_RULES = {
    VOCAB_MASTER: 15,
    QUIZ_CORRECT: 20,
    QUIZ_ATTEMPT: 5,
    LISTENING_CORRECT: 25,
    SPEAKING_GOOD: 25,
    SPEAKING_TRY: 10,
    WRITING_SUBMIT: 30,
    AI_GENERATE: 15
  };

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

  function buildGenerationPrompt(moduleId, level, count, topic) {
    const topicLine = topic && topic.trim()
      ? `Fokus topik: "${topic.trim()}".`
      : 'Gunakan topik beragam yang relevan (akademik, kehidupan sehari-hari, kerja, sains, atau budaya).';
    const levelGuide = level === 'Basic'
      ? 'Basic (CEFR A1-A2): kosakata umum, kalimat sederhana dan jelas.'
      : level === 'Intermediate'
        ? 'Intermediate (CEFR B1-B2): struktur kalimat majemuk, phrasal verbs, idiom umum, konteks diskusi/kerja.'
        : 'TOEFL Prep (CEFR C1/Akademik): gaya akademik universitas, kosakata tingkat lanjut, struktur grammar kompleks (inversion, reduced clause, parallel structure).';

    const schemas = {
      vocabulary: `Kembalikan JSON array berisi tepat ${count} objek dengan skema:
[
  {
    "word": "kata bahasa Inggris (unik)",
    "phonetic": "/IPA/",
    "pos": "noun|verb|adjective|adverb|phrase",
    "level": "${level}",
    "category": "kategori singkat",
    "meaningId": "arti bahasa Indonesia yang akurat",
    "definitionEn": "definisi singkat bahasa Inggris",
    "example": "1 kalimat contoh natural bahasa Inggris",
    "exampleId": "terjemahan contoh ke bahasa Indonesia",
    "synonyms": ["sinonim1", "sinonim2"]
  }
]`,
      reading: `Kembalikan JSON array berisi tepat ${count} objek soal pilihan ganda (Reading & Grammar) dengan skema:
[
  {
    "level": "${level}",
    "type": "Grammar|Structure|Reading Comprehension",
    "passage": "teks bacaan singkat 2-4 kalimat jika Reading Comprehension, atau string kosong jika murni Grammar/Structure",
    "question": "pertanyaan atau kalimat rumpang (gunakan _____ untuk rumpang) dalam bahasa Inggris",
    "options": ["opsi A", "opsi B", "opsi C", "opsi D"],
    "answer": 0,
    "explanation": "penjelasan detail & mudah dipahami dalam Bahasa Indonesia mengapa jawaban tersebut benar"
  }
]`,
      listening: `Kembalikan JSON array berisi tepat ${count} objek latihan Listening dengan skema:
[
  {
    "level": "${level}",
    "title": "judul singkat",
    "category": "Daily Conversation|Campus Life|Academic Lecture|Workplace",
    "transcript": "dialog atau monolog natural bahasa Inggris (3-5 kalimat; untuk dialog gunakan format 'Speaker A: ... Speaker B: ...')",
    "question": "pertanyaan pemahaman dalam bahasa Inggris",
    "options": ["opsi A", "opsi B", "opsi C", "opsi D"],
    "answer": 0,
    "explanation": "penjelasan singkat dalam Bahasa Indonesia",
    "tip": "tips listening singkat dalam Bahasa Indonesia"
  }
]`,
      speaking: `Kembalikan JSON array berisi tepat ${count} objek latihan Speaking & Pronunciation dengan skema:
[
  {
    "level": "${level}",
    "scenario": "konteks situasi singkat",
    "phrase": "kalimat bahasa Inggris yang akan diucapkan (6-18 kata, natural & jelas)",
    "phonetic": "/perkiraan IPA kata kunci atau intonasi/",
    "meaningId": "terjemahan natural ke Bahasa Indonesia",
    "tip": "tips pengucapan, stress, atau linking sound dalam Bahasa Indonesia"
  }
]`,
      writing: `Kembalikan JSON array berisi tepat ${count} objek latihan Writing dengan skema:
[
  {
    "level": "${level}",
    "type": "Sentence Builder|Email Practice|Opinion Paragraph|TOEFL Essay",
    "title": "judul tugas singkat",
    "prompt": "instruksi menulis jelas (boleh campur Indonesia & Inggris agar mudah dipahami)",
    "minWords": 30,
    "maxWords": 150,
    "keywords": ["kataKunci1", "kataKunci2", "kataKunci3"],
    "starter": "kalimat pembuka opsional",
    "sampleAnswer": "contoh jawaban ideal dalam bahasa Inggris yang sesuai level"
  }
]`
    };

    return `Anda adalah tutor Bahasa Inggris & TOEFL profesional untuk pembelajar Indonesia.
Buat ${count} item latihan BARU untuk modul "${moduleId}".
Tingkat kesulitan: ${levelGuide}
${topicLine}
${schemas[moduleId] || schemas.vocabulary}

PENTING:
- Kembalikan HANYA JSON array yang valid tanpa teks pengantar atau penutup.
- Pastikan indeks "answer" valid sesuai panjang array "options" (integer 0 sampai 3 untuk 4 opsi A-D, atau 0 sampai 4 untuk 5 opsi A-E).
- Pastikan semua isi edukatif, akurat secara tata bahasa, dan tidak menyinggung.`;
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
    APP_VERSION: '1.0.0',
    STORAGE_KEYS,
    GEMINI_MODELS,
    DEFAULT_SETTINGS,
    LEVEL_INFO,
    MODULE_META,
    XP_RULES,
    safeStorageGet,
    safeStorageSet,
    getSettings,
    saveSettings,
    getRankForXp,
    getGeminiEndpoint,
    buildGenerationPrompt,
    extractJsonArray,
    extractJsonObject
  };
})(window);
