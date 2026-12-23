/* ==========================================================================
   LinguaFlow - Main Application Controller
   Handles all 6 views, AI Gemini integration, offline fallbacks, timers,
   word popup dictionary, audio playback, speech recognition & persistence.
   ========================================================================== */
(function () {
  'use strict';

  const C = window.AppConfig;
  const Speech = window.SpeechEngine;

  const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];
  const PRACTICE_MODULES = ['reading', 'listening', 'speaking', 'writing'];

  const DATA_URLS = {
    vocabulary: './data/vocab.json',
    reading: './data/reading.json',
    structure: './data/structure.json',
    listening: './data/listening.json',
    speaking: './data/speaking.json',
    writing: './data/writing.json',
    dictionary: './data/dictionary.json'
  };

  // ---------- Application State ----------
  const state = {
    view: 'dashboard',
    settings: C.getSettings(),
    levelFilter: 'all',
    vocabSearch: '',
    vocabIndex: 0,
    vocabFlipped: false,
    vocabOnlyUnmastered: false,

    readingSubFilter: 'all',
    readingIndex: 0,
    readingSelected: null,
    readingTimerOn: false,
    readingTimerSec: 60,
    readingTimerHandle: null,
    readingStats: { answered: 0, correct: 0 },

    listeningIndex: 0,
    listeningSelected: null,
    listeningRate: 0.95,
    listeningShowTranscript: false,
    listeningPlaying: false,

    speakingIndex: 0,
    speakingRecording: false,
    speakingInterim: '',
    speakingTranscript: '',
    speakingResult: null,
    speakingManualMode: !Speech.hasSTT,

    writingIndex: 0,
    writingFeedback: null,
    writingShowSample: false,
    writingAiLoading: false,

    // Focus timer modal
    focusMinutes: 15,
    focusRemaining: 15 * 60,
    focusRunning: false,
    focusHandle: null,

    // Popup & confirm
    activeWord: null,
    confirmCallback: null,
    deferredInstallPrompt: null,

    // Base data loaded via fetch() from ./data/*.json
    dataLoading: true,
    dataError: '',
    dataFailedFiles: [],
    baseData: {
      vocabulary: [],
      reading: [],
      readingOnly: [],
      structureOnly: [],
      listening: [],
      speaking: [],
      writing: []
    },
    bonusPacks: {
      vocabulary: [],
      reading: [],
      listening: [],
      speaking: [],
      writing: []
    },
    miniDictionary: {},

    // Shuffled active practice sessions (re-randomized every session start)
    sessions: {
      reading: [],
      listening: [],
      speaking: [],
      writing: []
    },

    // Persistent data
    progress: loadProgress(),
    customData: loadCustomData(),
    vocabState: C.safeStorageGet(C.STORAGE_KEYS.VOCAB_STATE, {}),
    writingDrafts: C.safeStorageGet(C.STORAGE_KEYS.WRITING_DRAFTS, {})
  };

  state.levelFilter = state.settings.defaultLevel || 'all';
  state.listeningRate = Number(state.settings.speechRate) || 0.95;

  function loadProgress() {
    const def = {
      xp: 0,
      streak: 1,
      lastStudyDate: todayStr(),
      quizAnswered: 0,
      quizCorrect: 0,
      listeningDone: 0,
      speakingDone: 0,
      writingDone: 0,
      aiGeneratedCount: 0
    };
    const saved = C.safeStorageGet(C.STORAGE_KEYS.PROGRESS, null);
    const merged = Object.assign({}, def, saved || {});
    updateStreak(merged);
    return merged;
  }

  function loadCustomData() {
    const def = { vocabulary: [], reading: [], listening: [], speaking: [], writing: [] };
    const saved = C.safeStorageGet(C.STORAGE_KEYS.CUSTOM_DATA, null);
    return Object.assign({}, def, saved || {});
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function updateStreak(prog) {
    const today = todayStr();
    if (!prog.lastStudyDate) {
      prog.lastStudyDate = today;
      prog.streak = 1;
      return;
    }
    if (prog.lastStudyDate === today) return;
    const prev = new Date(prog.lastStudyDate + 'T00:00:00');
    const cur = new Date(today + 'T00:00:00');
    const diffDays = Math.round((cur - prev) / 86400000);
    if (diffDays === 1) {
      prog.streak = (prog.streak || 0) + 1;
    } else if (diffDays > 1) {
      prog.streak = 1;
    }
    prog.lastStudyDate = today;
    C.safeStorageSet(C.STORAGE_KEYS.PROGRESS, prog);
  }

  function saveProgress() {
    C.safeStorageSet(C.STORAGE_KEYS.PROGRESS, state.progress);
    updateSidebarMeta();
  }

  function saveCustomData() {
    const saved = C.safeStorageSet(C.STORAGE_KEYS.CUSTOM_DATA, state.customData);
    if (!saved) {
      showToast('Gagal menyimpan ke localStorage (penyimpanan penuh atau diblokir).', 'error');
    }
    updateSidebarMeta();
    return saved;
  }

  function addXp(amount, label) {
    if (!amount) return;
    state.progress.xp = (state.progress.xp || 0) + amount;
    state.progress.lastStudyDate = todayStr();
    saveProgress();
    if (label) showToast(`+${amount} XP — ${label}`, 'success');
  }

  // ---------- JSON Data Loader (fetch + merge with localStorage) ----------
  function splitBonusItems(list, defaultSource) {
    const arr = Array.isArray(list) ? list : [];
    const main = [];
    const bonus = [];
    arr.forEach((raw) => {
      if (!raw || typeof raw !== 'object') return;
      const item = defaultSource && !raw.sourceFile ? Object.assign({}, raw, { sourceFile: defaultSource }) : raw;
      if (item.isBonus) bonus.push(item);
      else main.push(item);
    });
    return { main, bonus };
  }

  async function fetchJson(url) {
    const resp = await fetch(url, { cache: 'no-cache' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} (${url})`);
    return resp.json();
  }

  async function loadBaseJsonData() {
    state.dataLoading = true;
    state.dataError = '';
    state.dataFailedFiles = [];

    const keys = Object.keys(DATA_URLS);
    const results = await Promise.allSettled(keys.map((k) => fetchJson(DATA_URLS[k])));

    const loaded = {};
    results.forEach((res, idx) => {
      const key = keys[idx];
      if (res.status === 'fulfilled') {
        loaded[key] = res.value;
      } else {
        state.dataFailedFiles.push(DATA_URLS[key]);
      }
    });

    const vocab = splitBonusItems(loaded.vocabulary, 'vocabulary');
    const readingOnly = splitBonusItems(loaded.reading, 'reading');
    const structureOnly = splitBonusItems(loaded.structure, 'structure');
    const listening = splitBonusItems(loaded.listening, 'listening');
    const speaking = splitBonusItems(loaded.speaking, 'speaking');
    const writing = splitBonusItems(loaded.writing, 'writing');

    state.baseData = {
      vocabulary: vocab.main,
      readingOnly: readingOnly.main,
      structureOnly: structureOnly.main,
      reading: readingOnly.main.concat(structureOnly.main),
      listening: listening.main,
      speaking: speaking.main,
      writing: writing.main
    };

    state.bonusPacks = {
      vocabulary: vocab.bonus,
      reading: readingOnly.bonus.concat(structureOnly.bonus),
      listening: listening.bonus,
      speaking: speaking.bonus,
      writing: writing.bonus
    };

    state.miniDictionary =
      loaded.dictionary && typeof loaded.dictionary === 'object' && !Array.isArray(loaded.dictionary)
        ? loaded.dictionary
        : {};

    state.dataLoading = false;

    if (PRACTICE_MODULES.includes(state.view)) {
      startPracticeSession(state.view);
    }

    if (state.dataFailedFiles.length > 0) {
      const isFileProtocol = typeof location !== 'undefined' && location.protocol === 'file:';
      state.dataError = isFileProtocol
        ? 'Browser memblokir fetch() pada mode file://. Buka aplikasi melalui server lokal (mis. http://localhost/english/) atau HTTPS agar seluruh file JSON dimuat.'
        : `Sebagian file JSON gagal dimuat (${state.dataFailedFiles.join(', ')}). Data lokal di browser tetap aktif.`;
      showToast(
        isFileProtocol
          ? 'Jalankan lewat http://localhost/english/ agar file JSON dapat dimuat.'
          : 'Sebagian data JSON gagal dimuat, memakai data yang tersedia.',
        'warning'
      );
    }

    updateSidebarMeta();
  }

  // ---------- Combined Data Helpers ----------
  function getModuleItems(moduleId, ignoreLevel) {
    const base = Array.isArray(state.baseData[moduleId]) ? state.baseData[moduleId] : [];
    const custom = Array.isArray(state.customData[moduleId]) ? state.customData[moduleId] : [];

    // Merge base JSON items with localStorage custom items without duplicate IDs
    const seen = new Set();
    const all = [];
    for (const item of base.concat(custom)) {
      if (!item || typeof item !== 'object') continue;
      if (item.id && seen.has(item.id)) continue;
      if (item.id) seen.add(item.id);
      all.push(item);
    }

    if (ignoreLevel || state.levelFilter === 'all') return all;
    return all.filter((item) => item.level === state.levelFilter);
  }

  function getReadingQuizItems() {
    const all = getModuleItems('reading');
    if (state.readingSubFilter === 'all') return all;
    if (state.readingSubFilter === 'reading') {
      return all.filter((item) => item.sourceFile === 'reading' || item.type === 'Reading Comprehension');
    }
    return all.filter((item) => item.sourceFile === 'structure' || (item.type !== 'Reading Comprehension' && item.sourceFile !== 'reading'));
  }

  // ---------- Fisher-Yates Session Shuffler ----------
  function shuffleArray(list) {
    const copy = Array.isArray(list) ? list.slice() : [];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function shuffleItemOptions(item) {
    if (!item || typeof item !== 'object') return item;
    if (!Array.isArray(item.options) || item.options.length <= 1) {
      return Object.assign({}, item);
    }
    const maxOpts = Math.min(item.options.length, OPTION_LETTERS.length);
    const correctIdx = Math.max(0, Math.min(maxOpts - 1, Number(item.answer) || 0));
    const pairs = item.options.slice(0, maxOpts).map((text, idx) => ({
      text,
      isCorrect: idx === correctIdx
    }));
    const shuffledPairs = shuffleArray(pairs);
    const newAnswer = Math.max(0, shuffledPairs.findIndex((p) => p.isCorrect));
    return Object.assign({}, item, {
      options: shuffledPairs.map((p) => p.text),
      answer: newAnswer
    });
  }

  function startPracticeSession(moduleId, priorityIds) {
    if (!PRACTICE_MODULES.includes(moduleId)) return [];
    const source = moduleId === 'reading' ? getReadingQuizItems() : getModuleItems(moduleId);

    let ordered;
    if (Array.isArray(priorityIds) && priorityIds.length > 0) {
      const pSet = new Set(priorityIds);
      const priority = shuffleArray(source.filter((x) => x && pSet.has(x.id)));
      const rest = shuffleArray(source.filter((x) => !x || !pSet.has(x.id)));
      ordered = priority.concat(rest);
    } else {
      ordered = shuffleArray(source);
    }

    const sessionList = ordered.map(shuffleItemOptions);
    state.sessions[moduleId] = sessionList;

    if (moduleId === 'reading') {
      state.readingIndex = 0;
      state.readingSelected = null;
      stopReadingTimer();
    } else if (moduleId === 'listening') {
      state.listeningIndex = 0;
      state.listeningSelected = null;
      state.listeningShowTranscript = false;
      state.listeningPlaying = false;
    } else if (moduleId === 'speaking') {
      state.speakingIndex = 0;
      state.speakingResult = null;
      state.speakingTranscript = '';
      state.speakingInterim = '';
    } else if (moduleId === 'writing') {
      state.writingIndex = 0;
      state.writingFeedback = null;
      state.writingShowSample = false;
    }
    return sessionList;
  }

  function getSessionItems(moduleId) {
    if (!PRACTICE_MODULES.includes(moduleId)) return getModuleItems(moduleId);
    const source = moduleId === 'reading' ? getReadingQuizItems() : getModuleItems(moduleId);
    const current = state.sessions[moduleId];
    if (!Array.isArray(current) || (current.length === 0 && source.length > 0)) {
      return startPracticeSession(moduleId);
    }
    return current;
  }

  function levelBadge(level) {
    const info = C.LEVEL_INFO[level] || C.LEVEL_INFO.all;
    return `<span class="badge ${info.badgeClass}">${escapeHtml(level)}</span>`;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Wrap English words into clickable dictionary buttons/spans
  function makeWordsClickable(text) {
    const safe = escapeHtml(text || '');
    return safe.replace(/([A-Za-z][A-Za-z'-]{1,})/g, (match) => {
      const clean = match.toLowerCase().replace(/^['-]+|['-]+$/g, '');
      if (!clean || clean.length < 2) return match;
      return `<span class="w-tap" role="button" tabindex="0" data-word="${escapeHtml(clean)}" title="Klik untuk arti kata">${match}</span>`;
    });
  }

  function lookupWordLocal(word) {
    const clean = Speech.normalizeWord(word);
    if (!clean) return null;

    // 1. Check vocabulary list (built-in + custom)
    const allVocab = getModuleItems('vocabulary', true);
    let found = allVocab.find((v) => v.word.toLowerCase() === clean);
    if (!found) {
      // simple plural/ed/ing stem check
      found = allVocab.find((v) => {
        const w = v.word.toLowerCase();
        return clean === w + 's' || clean === w + 'es' || clean === w + 'ed' || clean === w + 'ing';
      });
    }
    if (found) {
      return {
        word: found.word,
        phonetic: found.phonetic || '',
        pos: found.pos || 'word',
        meaningId: found.meaningId,
        example: found.example || '',
        exampleId: found.exampleId || '',
        source: 'vocabulary'
      };
    }

    // 2. Check miniDictionary (loaded from data/dictionary.json)
    const dict = state.miniDictionary || {};
    if (dict[clean]) {
      return {
        word: clean,
        phonetic: dict[clean].phonetic || '',
        pos: dict[clean].pos || 'word',
        meaningId: dict[clean].meaningId,
        example: '',
        exampleId: '',
        source: 'dict'
      };
    }
    return null;
  }

  // ---------- Toast & Modals ----------
  function showToast(message, type) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type || ''}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('hidden');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  }

  function askConfirm(title, message, onConfirm) {
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-message').textContent = message;
    state.confirmCallback = onConfirm;
    openModal('confirm-modal');
  }

  // ---------- Theme & Sidebar Meta ----------
  function applyTheme(theme) {
    const safeTheme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', safeTheme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', safeTheme === 'dark' ? '#0f1320' : '#3b5bdb');
  }

  function updateSidebarMeta() {
    const xp = state.progress.xp || 0;
    const rank = C.getRankForXp(xp);
    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setText('sidebar-level', `Lv. ${rank.levelNumber}`);
    setText('sidebar-xp', `${xp} XP`);
    setText('sidebar-rank', rank.title);
    const bar = document.getElementById('sidebar-xp-bar');
    if (bar) bar.style.width = `${rank.percent}%`;

    setText('nav-count-vocab', getModuleItems('vocabulary', true).length);
    setText('nav-count-reading', getModuleItems('reading', true).length);
    setText('nav-count-listening', getModuleItems('listening', true).length);
    setText('nav-count-speaking', getModuleItems('speaking', true).length);
    setText('nav-count-writing', getModuleItems('writing', true).length);

    const dot = document.getElementById('api-status-dot');
    if (dot) {
      const hasKey = Boolean(state.settings.apiKey && state.settings.apiKey.trim());
      dot.classList.toggle('online', hasKey);
      dot.title = hasKey ? 'Gemini API Key tersambung' : 'Mode Offline (API Key belum diisi)';
    }
  }

  // ---------- View Navigation ----------
  const VIEW_HEADERS = {
    dashboard: ['Beranda', 'Ringkasan belajar & progres harianmu'],
    vocabulary: ['Kosakata & Flashcards', 'Ketuk kartu untuk melihat arti, contoh, dan pelafalan'],
    reading: ['Reading & Grammar Quiz', 'Klik kata sulit di teks untuk membuka kamus popup'],
    listening: ['Listening Comprehension', 'Latih telinga dengan audio & transkrip interaktif'],
    speaking: ['Speaking Studio', 'Latih pengucapan dengan mikrofon atau mode ketik manual'],
    writing: ['Writing & TOEFL Essay', 'Tulis paragraf & dapatkan feedback otomatis atau via AI']
  };

  function navigate(view, priorityIds) {
    if (!VIEW_HEADERS[view]) view = 'dashboard';
    Speech.stopSpeaking();
    Speech.stopListening();
    stopReadingTimer();
    state.listeningPlaying = false;
    state.speakingRecording = false;
    state.view = view;

    if (!state.dataLoading && PRACTICE_MODULES.includes(view)) {
      startPracticeSession(view, priorityIds);
    }

    document.querySelectorAll('[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === view);
    });

    const [title, sub] = VIEW_HEADERS[view];
    document.getElementById('page-title').textContent = title;
    document.getElementById('page-subtitle').textContent = sub;

    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderView() {
    const root = document.getElementById('app-content');
    if (!root) return;
    if (state.dataLoading) {
      root.innerHTML = `<div class="empty-state" style="padding:56px 24px;">
        <div class="btn-spinner" style="width:28px;height:28px;border-width:3px;border-color:rgba(59,91,219,0.2);border-top-color:var(--primary);margin:0 auto 14px;"></div>
        <h3 style="margin:0 0 6px;">Memuat Materi Belajar...</h3>
        <p class="muted-text">Membaca dataset JSON lokal dan menggabungkan dengan progres tersimpan.</p>
      </div>`;
      return;
    }
    switch (state.view) {
      case 'dashboard': root.innerHTML = renderDashboard(); break;
      case 'vocabulary': root.innerHTML = renderVocabulary(); break;
      case 'reading': root.innerHTML = renderReading(); break;
      case 'listening': root.innerHTML = renderListening(); break;
      case 'speaking': root.innerHTML = renderSpeaking(); break;
      case 'writing': root.innerHTML = renderWriting(); break;
      default: root.innerHTML = renderDashboard();
    }
    bindViewEvents();
  }

  function renderAiButton(moduleId, label) {
    return `<button class="btn btn-ai btn-sm" type="button" data-open-ai="${escapeHtml(moduleId)}">
      <svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3z"/></svg>
      <span>${escapeHtml(label || 'Generate Soal Baru via AI')}</span>
    </button>`;
  }

  function renderLevelFilters() {
    const levels = ['all', 'Basic', 'Intermediate', 'TOEFL Prep'];
    return `<div class="filter-pills">
      ${levels.map((lv) => {
        const label = lv === 'all' ? 'Semua' : lv;
        const active = state.levelFilter === lv ? 'active' : '';
        return `<button class="pill-choice ${active}" type="button" data-level="${escapeHtml(lv)}">${escapeHtml(label)}</button>`;
      }).join('')}
    </div>`;
  }

  // ---------- 1. DASHBOARD ----------
  function renderDashboard() {
    const vocabAll = getModuleItems('vocabulary', true);
    const masteredCount = vocabAll.filter((v) => state.vocabState[v.id]).length;
    const totalItems =
      vocabAll.length +
      getModuleItems('reading', true).length +
      getModuleItems('listening', true).length +
      getModuleItems('speaking', true).length +
      getModuleItems('writing', true).length;
    const accuracy = state.progress.quizAnswered > 0
      ? Math.round((state.progress.quizCorrect / state.progress.quizAnswered) * 100)
      : 0;
    const hasKey = Boolean(state.settings.apiKey && state.settings.apiKey.trim());
    const rank = C.getRankForXp(state.progress.xp || 0);

    const byLevel = (lv) => {
      const items = [
        ...getModuleItems('vocabulary', true),
        ...getModuleItems('reading', true),
        ...getModuleItems('listening', true),
        ...getModuleItems('speaking', true),
        ...getModuleItems('writing', true)
      ];
      return items.filter((i) => i.level === lv).length;
    };

    return `
      ${state.dataError ? `<div class="alert-box alert-warning" style="margin-bottom:16px;">${escapeHtml(state.dataError)}</div>` : ''}
      <section class="hero-banner">
        <div class="hero-content">
          <span class="hero-eyebrow">${hasKey ? 'Gemini AI Aktif' : 'Mode Offline Siap Pakai'}</span>
          <h2 class="hero-title">Tingkatkan Bahasa Inggris &amp; Skor TOEFL Setiap Hari</h2>
          <p class="hero-desc">
            Tersedia <strong>${totalItems} materi latihan</strong> lengkap dari level Basic, Intermediate, hingga TOEFL Prep.
            Klik kata bahasa Inggris mana saja saat membaca untuk melihat arti instan &amp; mendengar pengucapannya.
          </p>
          <div class="hero-actions">
            <button class="btn btn-hero-white" type="button" data-goto="reading">Mulai Quiz Cepat</button>
            <button class="btn btn-hero-glass" type="button" data-open-ai="reading">Generate Soal Baru via AI</button>
          </div>
        </div>
      </section>

      <section class="stats-grid">
        <div class="stat-card">
          <div class="stat-label">Streak Harian</div>
          <div class="stat-value">${state.progress.streak || 1} <span style="font-size:16px;font-weight:700;">hari</span></div>
          <div class="stat-foot">Belajar konsisten tiap hari</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Total XP &amp; Rank</div>
          <div class="stat-value">${state.progress.xp || 0}</div>
          <div class="stat-foot">${escapeHtml(rank.title)} (Lv. ${rank.levelNumber})</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Kosakata Hafal</div>
          <div class="stat-value">${masteredCount}<span style="font-size:16px;color:var(--text-muted);">/${vocabAll.length}</span></div>
          <div class="stat-foot">Tersimpan di browser</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Akurasi Quiz</div>
          <div class="stat-value">${accuracy}%</div>
          <div class="stat-foot">${state.progress.quizCorrect}/${state.progress.quizAnswered} jawaban benar</div>
        </div>
      </section>

      <section class="module-grid">
        <button class="module-card" type="button" data-goto="vocabulary">
          <div class="module-card-icon"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg></div>
          <h3>Kosakata &amp; Flashcard</h3>
          <p>Kartu bolak-balik dengan IPA, audio pengucapan normal &amp; pelan, serta contoh kalimat.</p>
          <div class="module-card-meta"><span>${vocabAll.length} kata</span><span>Buka &rarr;</span></div>
        </button>
        <button class="module-card" type="button" data-goto="reading">
          <div class="module-card-icon teal"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h5"/></svg></div>
          <h3>Reading &amp; Grammar</h3>
          <p>Latihan tata bahasa, TOEFL Structure, dan pemahaman bacaan dengan timer opsional.</p>
          <div class="module-card-meta"><span>${getModuleItems('reading', true).length} soal</span><span>Buka &rarr;</span></div>
        </button>
        <button class="module-card" type="button" data-goto="listening">
          <div class="module-card-icon amber"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg></div>
          <h3>Listening Audio</h3>
          <p>Dialog percakapan &amp; kuliah mini dengan pengatur kecepatan dan transkrip tersembunyi.</p>
          <div class="module-card-meta"><span>${getModuleItems('listening', true).length} latihan</span><span>Buka &rarr;</span></div>
        </button>
        <button class="module-card" type="button" data-goto="speaking">
          <div class="module-card-icon rose"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg></div>
          <h3>Speaking Studio</h3>
          <p>Evaluasi pengucapan per kata lewat mikrofon atau mode dikte manual yang ramah semua browser.</p>
          <div class="module-card-meta"><span>${getModuleItems('speaking', true).length} frasa</span><span>Buka &rarr;</span></div>
        </button>
        <button class="module-card" type="button" data-goto="writing">
          <div class="module-card-icon"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg></div>
          <h3>Writing Studio</h3>
          <p>Tulis kalimat, email, &amp; esai TOEFL lengkap dengan pemeriksa lokal maupun Gemini AI.</p>
          <div class="module-card-meta"><span>${getModuleItems('writing', true).length} tugas</span><span>Buka &rarr;</span></div>
        </button>
      </section>

      <section class="dash-bottom-grid">
        <div class="card">
          <h3 style="margin:0 0 4px;font-size:16px;">Distribusi Materi per Level</h3>
          <p class="muted-text">Total ${totalItems} item siap dipakai termasuk ${Object.values(state.customData).reduce((a, b) => a + (b ? b.length : 0), 0)} item tambahan.</p>
          ${['Basic', 'Intermediate', 'TOEFL Prep'].map((lv) => {
            const cnt = byLevel(lv);
            const pct = totalItems ? Math.round((cnt / totalItems) * 100) : 0;
            const color = lv === 'Basic' ? 'var(--accent-teal)' : lv === 'Intermediate' ? 'var(--accent-amber)' : 'var(--accent-rose)';
            return `<div class="level-row">
              <div class="level-row-name">${escapeHtml(lv)}</div>
              <div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:${color};"></div></div>
              <div class="level-row-count">${cnt} item</div>
            </div>`;
          }).join('')}
        </div>

        <div class="card" style="display:flex;flex-direction:column;justify-content:space-between;gap:14px;">
          <div>
            <h3 style="margin:0 0 6px;font-size:16px;">Status Perangkat &amp; AI</h3>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">
              <span class="badge ${Speech.hasTTS ? 'badge-success' : 'badge-intermediate'}">TTS Audio: ${Speech.hasTTS ? 'Didukung' : 'Fallback Teks'}</span>
              <span class="badge ${Speech.hasSTT ? 'badge-success' : 'badge-intermediate'}">Mikrofon STT: ${Speech.hasSTT ? 'Didukung' : 'Mode Manual'}</span>
              <span class="badge ${hasKey ? 'badge-success' : 'badge-neutral'}">Gemini AI: ${hasKey ? 'Terhubung' : 'Belum Diisi'}</span>
            </div>
            <p class="muted-text" style="margin-top:10px;">
              ${hasKey
                ? 'Kamu bisa membuat soal baru tanpa batas & meminta koreksi grammar langsung di modul Writing.'
                : 'Aplikasi berjalan penuh secara offline. Isi Gemini API Key kapan saja untuk fitur generate soal AI tanpa batas.'}
            </p>
          </div>
          <div class="inline-actions wrap">
            <button class="btn btn-secondary btn-sm" type="button" id="dash-open-settings">Pengaturan API Key</button>
            <button class="btn btn-primary btn-sm" type="button" id="dash-open-timer">Mulai Timer Fokus</button>
          </div>
        </div>
      </section>
    `;
  }

  // ---------- 2. VOCABULARY ----------
  function getFilteredVocab() {
    let list = getModuleItems('vocabulary');
    if (state.vocabSearch.trim()) {
      const q = state.vocabSearch.trim().toLowerCase();
      list = list.filter((v) =>
        v.word.toLowerCase().includes(q) ||
        (v.meaningId || '').toLowerCase().includes(q) ||
        (v.category || '').toLowerCase().includes(q)
      );
    }
    if (state.vocabOnlyUnmastered) {
      list = list.filter((v) => !state.vocabState[v.id]);
    }
    return list;
  }

  function renderVocabulary() {
    const list = getFilteredVocab();
    if (state.vocabIndex >= list.length) state.vocabIndex = 0;
    const item = list[state.vocabIndex];
    const isMastered = item ? Boolean(state.vocabState[item.id]) : false;

    const body = list.length === 0
      ? `<div class="empty-state">
          <h3 style="margin:0 0 6px;">Tidak ada kosakata yang cocok</h3>
          <p class="muted-text" style="margin-bottom:14px;">Coba ubah filter pencarian atau tambahkan kosakata baru via AI.</p>
          ${renderAiButton('vocabulary')}
        </div>`
      : `<div class="vocab-layout">
          <div>
            <div class="flashcard-stage">
              <div class="flashcard ${state.vocabFlipped ? 'flipped' : ''}" id="vocab-flashcard" role="button" tabindex="0" aria-label="Ketuk untuk membalik kartu">
                <div class="flashcard-face flashcard-front">
                  <div class="fc-top">
                    ${levelBadge(item.level)}
                    <span class="badge badge-neutral">${escapeHtml(item.category || 'Umum')}</span>
                  </div>
                  <div class="fc-center">
                    <h2 class="fc-word">${escapeHtml(item.word)}</h2>
                    <p class="fc-phonetic">${escapeHtml(item.phonetic || '')}</p>
                    <span class="fc-pos">${escapeHtml(item.pos || '')}</span>
                  </div>
                  <div class="fc-hint">Ketuk kartu (atau tekan Spasi) untuk lihat arti &amp; contoh</div>
                </div>

                <div class="flashcard-face flashcard-back">
                  <div class="fc-top">
                    ${levelBadge(item.level)}
                    <span class="badge ${isMastered ? 'badge-success' : 'badge-neutral'}">${isMastered ? 'Sudah Hafal' : 'Belum Hafal'}</span>
                  </div>
                  <div>
                    <h3 class="fc-meaning">${escapeHtml(item.meaningId)}</h3>
                    <p class="fc-def">${escapeHtml(item.definitionEn || '')}</p>
                    <div class="fc-example-box">
                      <div>&ldquo;${makeWordsClickable(item.example || '')}&rdquo;</div>
                      <p class="fc-example-id">${escapeHtml(item.exampleId || '')}</p>
                    </div>
                  </div>
                  <div class="fc-hint">Sinonim: ${escapeHtml((item.synonyms || []).join(', ') || '-')}</div>
                </div>
              </div>
            </div>

            <div class="fc-controls">
              <div class="inline-actions wrap">
                <button class="btn btn-secondary btn-sm" type="button" id="vocab-speak-normal">Dengarkan</button>
                <button class="btn btn-secondary btn-sm" type="button" id="vocab-speak-slow">Pelan 0.7x</button>
                <button class="btn ${isMastered ? 'btn-success' : 'btn-primary'} btn-sm" type="button" id="vocab-toggle-master">
                  ${isMastered ? '✓ Sudah Hafal' : 'Tandai Hafal'}
                </button>
              </div>
              <div class="inline-actions">
                <button class="btn btn-secondary btn-sm" type="button" id="vocab-prev">&larr;</button>
                <span class="muted-text" style="font-weight:700;">${state.vocabIndex + 1} / ${list.length}</span>
                <button class="btn btn-secondary btn-sm" type="button" id="vocab-next">&rarr;</button>
              </div>
            </div>
          </div>

          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <h3 style="margin:0;font-size:15px;">Daftar Kata (${list.length})</h3>
              <label style="font-size:12.5px;display:flex;align-items:center;gap:6px;cursor:pointer;">
                <input type="checkbox" id="vocab-only-unmastered" ${state.vocabOnlyUnmastered ? 'checked' : ''} />
                <span>Belum hafal saja</span>
              </label>
            </div>
            <div class="vocab-list-panel">
              ${list.map((v, idx) => `
                <button class="vocab-row ${idx === state.vocabIndex ? 'active' : ''}" type="button" data-vocab-idx="${idx}">
                  <div>
                    <div class="vocab-row-word">${escapeHtml(v.word)}</div>
                    <div class="vocab-row-mean">${escapeHtml(v.meaningId)}</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;">
                    ${state.vocabState[v.id] ? '<span class="badge badge-success">✓</span>' : ''}
                    ${levelBadge(v.level)}
                  </div>
                </button>
              `).join('')}
            </div>
          </div>
        </div>`;

    return `
      <div class="module-toolbar">
        ${renderLevelFilters()}
        <div class="toolbar-right">
          <input type="search" class="search-input" id="vocab-search" placeholder="Cari kata / arti..." value="${escapeHtml(state.vocabSearch)}" />
          ${renderAiButton('vocabulary')}
        </div>
      </div>
      ${body}
    `;
  }

  // ---------- 3. READING & GRAMMAR QUIZ ----------
  function renderReadingSubFilters() {
    const tabs = [
      { id: 'all', label: 'Semua' },
      { id: 'reading', label: 'Reading' },
      { id: 'structure', label: 'Structure & Grammar' }
    ];
    return `<div class="filter-pills" style="margin-bottom:12px;">
      ${tabs.map((t) => `<button class="pill-choice ${state.readingSubFilter === t.id ? 'active' : ''}" type="button" data-reading-sub="${t.id}">${escapeHtml(t.label)}</button>`).join('')}
    </div>`;
  }

  function renderReading() {
    const list = getSessionItems('reading');
    if (state.readingIndex >= list.length) state.readingIndex = 0;
    const item = list[state.readingIndex];

    if (!item) {
      return `<div class="module-toolbar">${renderLevelFilters()}${renderAiButton('reading')}</div>
        ${renderReadingSubFilters()}
        <div class="empty-state"><p class="muted-text">Belum ada soal pada filter ini.</p></div>`;
    }

    const keys = OPTION_LETTERS;
    const answered = state.readingSelected !== null;
    const isCorrect = state.readingSelected === item.answer;

    return `
      <div class="module-toolbar">
        ${renderLevelFilters()}
        <div class="toolbar-right">
          <button class="btn ${state.readingTimerOn ? 'btn-primary' : 'btn-secondary'} btn-sm" type="button" id="reading-toggle-timer">
            ${state.readingTimerOn ? 'Timer Aktif (60s)' : 'Aktifkan Timer 60s'}
          </button>
          ${renderAiButton('reading')}
        </div>
      </div>
      ${renderReadingSubFilters()}

      <div class="card practice-card">
        <div class="practice-meta">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${levelBadge(item.level)}
            <span class="badge badge-primary">${escapeHtml(item.type || 'Quiz')}</span>
            <span class="muted-text" style="font-weight:700;">Soal ${state.readingIndex + 1} / ${list.length}</span>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            ${state.readingTimerOn ? `<span class="quiz-timer-badge ${state.readingTimerSec <= 15 ? 'urgent' : ''}" id="reading-timer-badge">${state.readingTimerSec}s</span>` : ''}
            <span class="badge badge-neutral">Skor Sesi: ${state.readingStats.correct}/${state.readingStats.answered}</span>
          </div>
        </div>

        ${item.passage ? `<div class="passage-box">${makeWordsClickable(item.passage)}</div>` : ''}

        <p class="question-text">${makeWordsClickable(item.question)}</p>

        <div class="options-list">
          ${item.options.map((opt, idx) => {
            let cls = '';
            if (answered) {
              if (idx === item.answer) cls = 'correct';
              else if (idx === state.readingSelected) cls = 'wrong';
            }
            return `<button class="option-btn ${cls}" type="button" data-reading-opt="${idx}" ${answered ? 'disabled' : ''}>
              <span class="option-key">${keys[idx] || idx + 1}</span>
              <span>${escapeHtml(opt)}</span>
            </button>`;
          }).join('')}
        </div>

        ${answered ? `
          <div class="feedback-box ${isCorrect ? 'ok' : 'err'}">
            <p class="feedback-title">${isCorrect ? 'Benar sekali!' : state.readingSelected === -1 ? 'Waktu habis!' : 'Belum tepat — jawaban benar: ' + escapeHtml(keys[item.answer])}</p>
            <p class="feedback-text">${escapeHtml(item.explanation || '')}</p>
          </div>
        ` : ''}

        <div class="quiz-footer">
          <div class="inline-actions">
            <button class="btn btn-secondary btn-sm" type="button" id="reading-prev">&larr; Sebelumnya</button>
            <button class="btn btn-secondary btn-sm" type="button" id="reading-listen-q">Baca Soal</button>
          </div>
          <div class="inline-actions">
            <button class="btn btn-secondary btn-sm" type="button" id="reading-shuffle">Acak Ulang Sesi</button>
            <button class="btn btn-primary btn-sm" type="button" id="reading-next">Soal Berikutnya &rarr;</button>
          </div>
        </div>
      </div>
    `;
  }

  function startReadingTimer() {
    stopReadingTimer();
    if (!state.readingTimerOn || state.readingSelected !== null) return;
    state.readingTimerSec = 60;
    state.readingTimerHandle = setInterval(() => {
      state.readingTimerSec--;
      const badge = document.getElementById('reading-timer-badge');
      if (badge) {
        badge.textContent = `${Math.max(0, state.readingTimerSec)}s`;
        badge.classList.toggle('urgent', state.readingTimerSec <= 15);
      }
      if (state.readingTimerSec <= 0) {
        stopReadingTimer();
        state.readingSelected = -1; // timeout
        state.readingStats.answered++;
        state.progress.quizAnswered++;
        saveProgress();
        Speech.playChime('error', state.settings.soundEffects);
        renderView();
      }
    }, 1000);
  }

  function stopReadingTimer() {
    if (state.readingTimerHandle) {
      clearInterval(state.readingTimerHandle);
      state.readingTimerHandle = null;
    }
  }

  // ---------- 4. LISTENING ----------
  function renderListening() {
    const list = getSessionItems('listening');
    if (state.listeningIndex >= list.length) state.listeningIndex = 0;
    const item = list[state.listeningIndex];

    if (!item) {
      return `<div class="module-toolbar">${renderLevelFilters()}${renderAiButton('listening')}</div>
        <div class="empty-state"><p class="muted-text">Belum ada latihan listening pada filter ini.</p></div>`;
    }

    const keys = OPTION_LETTERS;
    const answered = state.listeningSelected !== null;
    const isCorrect = state.listeningSelected === item.answer;
    const showTranscript = state.listeningShowTranscript || !Speech.hasTTS;

    return `
      <div class="module-toolbar">
        ${renderLevelFilters()}
        <div class="toolbar-right">
          ${renderAiButton('listening')}
        </div>
      </div>

      <div class="card practice-card">
        <div class="practice-meta">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${levelBadge(item.level)}
            <span class="badge badge-neutral">${escapeHtml(item.category || 'Audio')}</span>
          </div>
          <span class="muted-text" style="font-weight:700;">Audio ${state.listeningIndex + 1} / ${list.length}</span>
        </div>

        <h2 style="margin:0 0 12px;font-size:20px;">${escapeHtml(item.title)}</h2>

        ${!Speech.hasTTS ? `
          <div class="alert-box alert-warning">
            Browser ini tidak mendukung Text-to-Speech otomatis. Transkrip ditampilkan sebagai mode baca alternatif agar latihan tetap berjalan lancar.
          </div>
        ` : ''}

        <div class="audio-player-box">
          <div class="audio-row">
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
              <button class="btn btn-primary" type="button" id="listen-play-btn">
                ${state.listeningPlaying ? 'Hentikan Audio' : 'Putar Audio'}
              </button>
              <div class="wave-bars ${state.listeningPlaying ? 'playing' : ''}" id="listen-waves" aria-hidden="true">
                <span></span><span></span><span></span><span></span><span></span>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${[0.75, 0.95, 1.15].map((r) => `
                <button class="pill-choice ${Math.abs(state.listeningRate - r) < 0.05 ? 'active' : ''}" type="button" data-listen-rate="${r}">${r === 0.95 ? '1.0x' : r + 'x'}</button>
              `).join('')}
            </div>
          </div>

          <div class="inline-actions wrap">
            <button class="btn btn-secondary btn-sm" type="button" id="listen-toggle-transcript">
              ${showTranscript ? 'Sembunyikan Transkrip' : 'Tampilkan Transkrip'}
            </button>
            <span class="muted-text">Tip: Coba jawab dulu sebelum membuka transkrip!</span>
          </div>

          ${showTranscript ? `<div class="transcript-box">${makeWordsClickable(item.transcript)}</div>` : ''}
        </div>

        <p class="question-text">${makeWordsClickable(item.question)}</p>

        <div class="options-list">
          ${item.options.map((opt, idx) => {
            let cls = '';
            if (answered) {
              if (idx === item.answer) cls = 'correct';
              else if (idx === state.listeningSelected) cls = 'wrong';
            }
            return `<button class="option-btn ${cls}" type="button" data-listen-opt="${idx}" ${answered ? 'disabled' : ''}>
              <span class="option-key">${keys[idx] || idx + 1}</span>
              <span>${escapeHtml(opt)}</span>
            </button>`;
          }).join('')}
        </div>

        ${answered ? `
          <div class="feedback-box ${isCorrect ? 'ok' : 'err'}">
            <p class="feedback-title">${isCorrect ? 'Mantap, pendengaranmu tajam!' : 'Jawaban tepat: ' + escapeHtml(keys[item.answer])}</p>
            <p class="feedback-text">${escapeHtml(item.explanation || '')}</p>
            ${item.tip ? `<p class="feedback-text" style="margin-top:6px;"><strong>Strategi:</strong> ${escapeHtml(item.tip)}</p>` : ''}
          </div>
        ` : ''}

        <div class="quiz-footer">
          <button class="btn btn-secondary btn-sm" type="button" id="listen-prev">&larr; Sebelumnya</button>
          <div class="inline-actions">
            <button class="btn btn-secondary btn-sm" type="button" id="listen-shuffle">Acak Ulang Sesi</button>
            <button class="btn btn-primary btn-sm" type="button" id="listen-next">Latihan Berikutnya &rarr;</button>
          </div>
        </div>
      </div>
    `;
  }

  // ---------- 5. SPEAKING ----------
  function renderSpeaking() {
    const list = getSessionItems('speaking');
    if (state.speakingIndex >= list.length) state.speakingIndex = 0;
    const item = list[state.speakingIndex];

    if (!item) {
      return `<div class="module-toolbar">${renderLevelFilters()}${renderAiButton('speaking')}</div>
        <div class="empty-state"><p class="muted-text">Belum ada frasa speaking pada filter ini.</p></div>`;
    }

    const res = state.speakingResult;

    return `
      <div class="module-toolbar">
        ${renderLevelFilters()}
        <div class="toolbar-right">
          ${renderAiButton('speaking')}
        </div>
      </div>

      <div class="card practice-card">
        <div class="practice-meta">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${levelBadge(item.level)}
            <span class="badge badge-neutral">${escapeHtml(item.scenario || 'Speaking')}</span>
          </div>
          <span class="muted-text" style="font-weight:700;">Frasa ${state.speakingIndex + 1} / ${list.length}</span>
        </div>

        <div class="speak-phrase-box">
          <p class="speak-phrase">${makeWordsClickable(item.phrase)}</p>
          <p class="fc-phonetic" style="font-size:14px;">${escapeHtml(item.phonetic || '')}</p>
          <p class="muted-text" style="margin-top:6px;">${escapeHtml(item.meaningId || '')}</p>
        </div>

        <div class="alert-box alert-info" style="margin-bottom:14px;">
          <strong>Tips Pengucapan:</strong> ${escapeHtml(item.tip || 'Ucapkan dengan tenang dan jelas mengikuti intonasi audio contoh.')}
        </div>

        ${!Speech.hasSTT ? `
          <div class="alert-box alert-warning">
            Browser ini tidak mendukung <strong>SpeechRecognition</strong> (mikrofon otomatis). Disarankan Chrome/Edge versi terbaru, atau gunakan <strong>Mode Ketik / Dikte Manual</strong> di bawah agar tetap bisa berlatih!
          </div>
        ` : ''}

        <div class="speak-controls">
          <button class="btn btn-secondary" type="button" id="speak-listen-normal">Contoh Audio</button>
          <button class="btn btn-secondary" type="button" id="speak-listen-slow">Pelan 0.75x</button>
          ${Speech.hasSTT ? `
            <button class="mic-btn ${state.speakingRecording ? 'recording' : ''}" type="button" id="speak-mic-btn">
              <svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg>
              <span>${state.speakingRecording ? 'Berhenti Rekam' : 'Mulai Rekam Suara'}</span>
            </button>
          ` : ''}
        </div>

        ${state.speakingInterim ? `<p class="muted-text" style="text-align:center;">Mendengar: <em>${escapeHtml(state.speakingInterim)}</em></p>` : ''}

        <div style="margin-top:14px;">
          <label class="field">
            <span>Mode Manual / Edit Transkrip (${Speech.hasSTT ? 'opsional sebagai fallback' : 'ketik kalimat yang kamu dengar/ucapkan'})</span>
            <div class="input-group">
              <input type="text" id="speak-manual-input" placeholder="Ketik kalimat bahasa Inggris di sini untuk dicek..." value="${escapeHtml(state.speakingTranscript)}" />
              <button class="btn btn-primary btn-sm" type="button" id="speak-check-manual">Cek Skor</button>
            </div>
          </label>
        </div>

        ${res ? `
          <div class="feedback-box ${res.score >= 75 ? 'ok' : ''}" style="margin-top:16px;">
            <p class="feedback-title">Skor Kecocokan: ${res.score}% (${res.matchedCount}/${res.totalCount} kata)</p>
            <p class="feedback-text">
              ${res.score >= 85 ? 'Luar biasa! Pengucapanmu sangat akurat dan jelas.' : res.score >= 60 ? 'Bagus! Coba ulangi kata yang ditandai kuning atau merah.' : 'Terus berlatih! Dengarkan audio pelan lalu ucapkan per frasa.'}
            </p>
            <div class="diff-words">
              ${res.wordDiff.map((w) => `<span class="diff-word ${w.status}">${escapeHtml(w.word)}</span>`).join('')}
            </div>
          </div>
        ` : ''}

        <div class="quiz-footer">
          <button class="btn btn-secondary btn-sm" type="button" id="speak-prev">&larr; Sebelumnya</button>
          <div class="inline-actions">
            <button class="btn btn-secondary btn-sm" type="button" id="speak-shuffle">Acak Ulang Sesi</button>
            <button class="btn btn-primary btn-sm" type="button" id="speak-next">Frasa Berikutnya &rarr;</button>
          </div>
        </div>
      </div>
    `;
  }

  // ---------- 6. WRITING ----------
  function renderWriting() {
    const list = getSessionItems('writing');
    if (state.writingIndex >= list.length) state.writingIndex = 0;
    const item = list[state.writingIndex];

    if (!item) {
      return `<div class="module-toolbar">${renderLevelFilters()}${renderAiButton('writing')}</div>
        <div class="empty-state"><p class="muted-text">Belum ada tugas writing pada filter ini.</p></div>`;
    }

    const draft = state.writingDrafts[item.id] || '';
    const words = countWords(draft);
    const hasKey = Boolean(state.settings.apiKey && state.settings.apiKey.trim());

    return `
      <div class="module-toolbar">
        ${renderLevelFilters()}
        <div class="toolbar-right">
          ${renderAiButton('writing')}
        </div>
      </div>

      <div class="card practice-card">
        <div class="practice-meta">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${levelBadge(item.level)}
            <span class="badge badge-primary">${escapeHtml(item.type || 'Writing')}</span>
          </div>
          <span class="muted-text" style="font-weight:700;">Tugas ${state.writingIndex + 1} / ${list.length}</span>
        </div>

        <h2 style="margin:0 0 8px;font-size:21px;">${escapeHtml(item.title)}</h2>
        <p style="margin:0 0 10px;color:var(--text-secondary);">${makeWordsClickable(item.prompt)}</p>

        <div class="muted-text" style="font-size:12.5px;">Kata kunci target (klik akan menyala saat dipakai):</div>
        <div class="keyword-chips" id="writing-keywords">
          ${(item.keywords || []).map((kw) => {
            const used = draft.toLowerCase().includes(kw.toLowerCase());
            return `<span class="kw-chip ${used ? 'used' : ''}">${escapeHtml(kw)}</span>`;
          }).join('')}
        </div>

        <textarea class="writing-area" id="writing-textarea" placeholder="${escapeHtml(item.starter || 'Mulai menulis jawaban bahasa Inggris kamu di sini...')}">${escapeHtml(draft)}</textarea>

        <div class="writing-stats">
          <span id="writing-word-count"><strong>${words}</strong> kata (target ${item.minWords || 30}–${item.maxWords || 150} kata)</span>
          <span id="writing-saved-label" class="muted-text">Draf otomatis tersimpan</span>
        </div>

        <div class="inline-actions wrap">
          <button class="btn btn-primary" type="button" id="writing-check-btn" ${state.writingAiLoading ? 'disabled' : ''}>
            ${state.writingAiLoading ? '<span class="btn-spinner"></span><span>Memeriksa...</span>' : (hasKey ? 'Cek Grammar &amp; Skor via AI' : 'Cek Tulisan (Analisis Lokal)')}
          </button>
          <button class="btn btn-secondary" type="button" id="writing-use-starter">Pakai Kalimat Pembuka</button>
          <button class="btn btn-secondary" type="button" id="writing-toggle-sample">${state.writingShowSample ? 'Sembunyikan Contoh' : 'Lihat Contoh Ideal'}</button>
        </div>

        ${state.writingFeedback ? `
          <div class="feedback-box ok" style="margin-top:16px;">
            <p class="feedback-title">${escapeHtml(state.writingFeedback.title)}</p>
            <div class="feedback-text" style="white-space:pre-line;">${escapeHtml(state.writingFeedback.body)}</div>
          </div>
        ` : ''}

        ${state.writingShowSample ? `
          <div class="feedback-box" style="margin-top:14px;">
            <p class="feedback-title">Contoh Jawaban Ideal (${escapeHtml(item.level)})</p>
            <p class="feedback-text" style="font-style:italic;line-height:1.65;">${makeWordsClickable(item.sampleAnswer || '')}</p>
          </div>
        ` : ''}

        <div class="quiz-footer">
          <button class="btn btn-secondary btn-sm" type="button" id="writing-prev">&larr; Sebelumnya</button>
          <div class="inline-actions">
            <button class="btn btn-secondary btn-sm" type="button" id="writing-shuffle">Acak Ulang Sesi</button>
            <button class="btn btn-primary btn-sm" type="button" id="writing-next">Tugas Berikutnya &rarr;</button>
          </div>
        </div>
      </div>
    `;
  }

  function countWords(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).filter(Boolean).length;
  }

  function analyzeWritingLocally(text, item) {
    const clean = text.trim();
    const words = countWords(clean);
    const sentences = clean.split(/[.!?]+/).filter((s) => s.trim().length > 2).length;
    const usedKw = (item.keywords || []).filter((k) => clean.toLowerCase().includes(k.toLowerCase()));
    const tips = [];

    if (words < (item.minWords || 25)) {
      tips.push(`• Tambah sekitar ${(item.minWords || 25) - words} kata lagi agar memenuhi target minimum.`);
    } else {
      tips.push(`• Panjang tulisan sudah baik (${words} kata, ${sentences} kalimat).`);
    }

    if (!/^[A-Z]/.test(clean)) {
      tips.push('• Mulai kalimat pertama dengan huruf kapital.');
    }
    if (!/[.!?]$/.test(clean)) {
      tips.push('• Akhiri tulisan dengan tanda baca titik, seru, atau tanya.');
    }
    if (/\bi\b/.test(clean)) {
      tips.push('• Perhatikan kata ganti "i" huruf kecil — dalam bahasa Inggris selalu ditulis "I".');
    }

    const transitions = ['however', 'moreover', 'therefore', 'first', 'then', 'finally', 'because', 'although', 'consequently', 'furthermore'];
    const foundTrans = transitions.filter((t) => clean.toLowerCase().includes(t));
    if (foundTrans.length > 0) {
      tips.push(`• Bagus! Kamu memakai kata transisi: ${foundTrans.join(', ')}.`);
    } else {
      tips.push('• Coba tambahkan kata hubung seperti "because", "however", atau "therefore" agar alur lebih rapi.');
    }

    tips.push(`• Kata kunci target terpakai: ${usedKw.length}/${(item.keywords || []).length}.`);

    const score = Math.min(100, 45 + (words >= (item.minWords || 25) ? 20 : 8) + usedKw.length * 7 + (foundTrans.length ? 10 : 0) + (/^[A-Z]/.test(clean) && /[.!?]$/.test(clean) ? 5 : 0));
    return {
      title: `Analisis Lokal — Estimasi Skor: ${score}/100`,
      body: tips.join('\n') + '\n\n(Tips: Masukkan Gemini API Key di Pengaturan untuk koreksi grammar kalimat demi kalimat!)'
    };
  }

  // ---------- Bind Dynamic View Events ----------
  function bindViewEvents() {
    // Common navigation shortcuts & level pills
    document.querySelectorAll('[data-goto]').forEach((el) => {
      el.addEventListener('click', () => navigate(el.dataset.goto));
    });
    document.querySelectorAll('[data-open-ai]').forEach((el) => {
      el.addEventListener('click', () => openAiModal(el.dataset.openAi));
    });
    document.querySelectorAll('[data-level]').forEach((el) => {
      el.addEventListener('click', () => {
        state.levelFilter = el.dataset.level;
        state.vocabIndex = 0;
        state.vocabFlipped = false;
        stopReadingTimer();
        Speech.stopSpeaking();
        if (PRACTICE_MODULES.includes(state.view)) {
          startPracticeSession(state.view);
        }
        renderView();
      });
    });

    // Clickable words inside passages/transcripts/examples
    document.querySelectorAll('.w-tap').forEach((el) => {
      const handler = (e) => {
        e.stopPropagation();
        openWordPopup(el.dataset.word);
      };
      el.addEventListener('click', handler);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handler(e);
        }
      });
    });

    // Dashboard buttons
    const dSet = document.getElementById('dash-open-settings');
    if (dSet) dSet.addEventListener('click', openSettingsModal);
    const dTim = document.getElementById('dash-open-timer');
    if (dTim) dTim.addEventListener('click', () => openModal('timer-modal'));

    // Vocabulary bindings
    if (state.view === 'vocabulary') {
      const list = getFilteredVocab();
      const item = list[state.vocabIndex];
      const card = document.getElementById('vocab-flashcard');
      if (card) {
        card.addEventListener('click', () => {
          state.vocabFlipped = !state.vocabFlipped;
          card.classList.toggle('flipped', state.vocabFlipped);
          Speech.playChime('flip', state.settings.soundEffects);
        });
      }
      const search = document.getElementById('vocab-search');
      if (search) {
        search.addEventListener('input', (e) => {
          state.vocabSearch = e.target.value;
          state.vocabIndex = 0;
          state.vocabFlipped = false;
          renderView();
          const refocus = document.getElementById('vocab-search');
          if (refocus) {
            refocus.focus();
            refocus.setSelectionRange(refocus.value.length, refocus.value.length);
          }
        });
      }
      const onlyUn = document.getElementById('vocab-only-unmastered');
      if (onlyUn) {
        onlyUn.addEventListener('change', (e) => {
          state.vocabOnlyUnmastered = e.target.checked;
          state.vocabIndex = 0;
          state.vocabFlipped = false;
          renderView();
        });
      }
      document.querySelectorAll('[data-vocab-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.vocabIndex = Number(btn.dataset.vocabIdx);
          state.vocabFlipped = false;
          renderView();
        });
      });
      const speakNorm = document.getElementById('vocab-speak-normal');
      if (speakNorm && item) speakNorm.addEventListener('click', () => speakWithToast(item.word, state.settings.speechRate));
      const speakSlow = document.getElementById('vocab-speak-slow');
      if (speakSlow && item) speakSlow.addEventListener('click', () => speakWithToast(item.word, 0.7));
      const masterBtn = document.getElementById('vocab-toggle-master');
      if (masterBtn && item) {
        masterBtn.addEventListener('click', () => {
          const next = !state.vocabState[item.id];
          if (next) {
            state.vocabState[item.id] = true;
            addXp(C.XP_RULES.VOCAB_MASTER, `Hafal "${item.word}"`);
          } else {
            delete state.vocabState[item.id];
          }
          C.safeStorageSet(C.STORAGE_KEYS.VOCAB_STATE, state.vocabState);
          renderView();
        });
      }
      const prevBtn = document.getElementById('vocab-prev');
      if (prevBtn && list.length) prevBtn.addEventListener('click', () => {
        state.vocabIndex = (state.vocabIndex - 1 + list.length) % list.length;
        state.vocabFlipped = false;
        renderView();
      });
      const nextBtn = document.getElementById('vocab-next');
      if (nextBtn && list.length) nextBtn.addEventListener('click', () => {
        state.vocabIndex = (state.vocabIndex + 1) % list.length;
        state.vocabFlipped = false;
        renderView();
      });
    }

    // Reading bindings
    if (state.view === 'reading') {
      document.querySelectorAll('[data-reading-sub]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.readingSubFilter = btn.dataset.readingSub;
          Speech.stopSpeaking();
          startPracticeSession('reading');
          renderView();
        });
      });
      const list = getSessionItems('reading');
      const item = list[state.readingIndex];
      document.querySelectorAll('[data-reading-opt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (state.readingSelected !== null || !item) return;
          stopReadingTimer();
          const chosen = Number(btn.dataset.readingOpt);
          state.readingSelected = chosen;
          state.readingStats.answered++;
          state.progress.quizAnswered++;
          if (chosen === item.answer) {
            state.readingStats.correct++;
            state.progress.quizCorrect++;
            Speech.playChime('success', state.settings.soundEffects);
            addXp(C.XP_RULES.QUIZ_CORRECT, 'Jawaban Reading tepat');
          } else {
            Speech.playChime('error', state.settings.soundEffects);
            addXp(C.XP_RULES.QUIZ_ATTEMPT);
          }
          renderView();
        });
      });
      const tToggle = document.getElementById('reading-toggle-timer');
      if (tToggle) tToggle.addEventListener('click', () => {
        state.readingTimerOn = !state.readingTimerOn;
        if (state.readingTimerOn) startReadingTimer();
        else stopReadingTimer();
        renderView();
      });
      const lBtn = document.getElementById('reading-listen-q');
      if (lBtn && item) lBtn.addEventListener('click', () => {
        const text = (item.passage ? item.passage + ' ' : '') + item.question;
        speakWithToast(text, state.settings.speechRate);
      });
      const prev = document.getElementById('reading-prev');
      if (prev && list.length) prev.addEventListener('click', () => {
        state.readingIndex = (state.readingIndex - 1 + list.length) % list.length;
        state.readingSelected = null;
        startReadingTimer();
        renderView();
      });
      const next = document.getElementById('reading-next');
      if (next && list.length) next.addEventListener('click', () => {
        state.readingIndex = (state.readingIndex + 1) % list.length;
        state.readingSelected = null;
        startReadingTimer();
        renderView();
      });
      const shuf = document.getElementById('reading-shuffle');
      if (shuf && list.length) shuf.addEventListener('click', () => {
        Speech.stopSpeaking();
        startPracticeSession('reading');
        showToast('Urutan soal & pilihan jawaban diacak ulang!', 'info');
        renderView();
      });
      if (state.readingTimerOn && state.readingSelected === null && !state.readingTimerHandle) {
        startReadingTimer();
      }
    }

    // Listening bindings
    if (state.view === 'listening') {
      const list = getSessionItems('listening');
      const item = list[state.listeningIndex];
      const playBtn = document.getElementById('listen-play-btn');
      if (playBtn && item) {
        playBtn.addEventListener('click', () => {
          if (state.listeningPlaying) {
            Speech.stopSpeaking();
            state.listeningPlaying = false;
            renderView();
            return;
          }
          const ok = Speech.speak(item.transcript, {
            rate: state.listeningRate,
            voiceName: state.settings.voiceName,
            onStart: () => {
              state.listeningPlaying = true;
              const b = document.getElementById('listen-play-btn');
              const w = document.getElementById('listen-waves');
              if (b) b.textContent = 'Hentikan Audio';
              if (w) w.classList.add('playing');
            },
            onEnd: () => {
              state.listeningPlaying = false;
              const b = document.getElementById('listen-play-btn');
              const w = document.getElementById('listen-waves');
              if (b) b.textContent = 'Putar Audio';
              if (w) w.classList.remove('playing');
            },
            onError: (msg) => {
              state.listeningPlaying = false;
              state.listeningShowTranscript = true;
              showToast(msg, 'warning');
              renderView();
            }
          });
          if (!ok) {
            state.listeningShowTranscript = true;
            renderView();
          }
        });
      }
      document.querySelectorAll('[data-listen-rate]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.listeningRate = Number(btn.dataset.listenRate);
          Speech.stopSpeaking();
          state.listeningPlaying = false;
          renderView();
        });
      });
      const trBtn = document.getElementById('listen-toggle-transcript');
      if (trBtn) trBtn.addEventListener('click', () => {
        state.listeningShowTranscript = !state.listeningShowTranscript;
        renderView();
      });
      document.querySelectorAll('[data-listen-opt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (state.listeningSelected !== null || !item) return;
          const chosen = Number(btn.dataset.listenOpt);
          state.listeningSelected = chosen;
          state.progress.listeningDone = (state.progress.listeningDone || 0) + 1;
          if (chosen === item.answer) {
            Speech.playChime('success', state.settings.soundEffects);
            addXp(C.XP_RULES.LISTENING_CORRECT, 'Listening benar');
          } else {
            Speech.playChime('error', state.settings.soundEffects);
            addXp(C.XP_RULES.QUIZ_ATTEMPT);
          }
          renderView();
        });
      });
      const prev = document.getElementById('listen-prev');
      if (prev && list.length) prev.addEventListener('click', () => {
        Speech.stopSpeaking();
        state.listeningPlaying = false;
        state.listeningIndex = (state.listeningIndex - 1 + list.length) % list.length;
        state.listeningSelected = null;
        state.listeningShowTranscript = false;
        renderView();
      });
      const lShuf = document.getElementById('listen-shuffle');
      if (lShuf && list.length) lShuf.addEventListener('click', () => {
        Speech.stopSpeaking();
        startPracticeSession('listening');
        showToast('Urutan audio & pilihan jawaban diacak ulang!', 'info');
        renderView();
      });
      const next = document.getElementById('listen-next');
      if (next && list.length) next.addEventListener('click', () => {
        Speech.stopSpeaking();
        state.listeningPlaying = false;
        state.listeningIndex = (state.listeningIndex + 1) % list.length;
        state.listeningSelected = null;
        state.listeningShowTranscript = false;
        renderView();
      });
    }

    // Speaking bindings
    if (state.view === 'speaking') {
      const list = getSessionItems('speaking');
      const item = list[state.speakingIndex];
      const sNorm = document.getElementById('speak-listen-normal');
      if (sNorm && item) sNorm.addEventListener('click', () => speakWithToast(item.phrase, state.settings.speechRate));
      const sSlow = document.getElementById('speak-listen-slow');
      if (sSlow && item) sSlow.addEventListener('click', () => speakWithToast(item.phrase, 0.72));

      const micBtn = document.getElementById('speak-mic-btn');
      if (micBtn && item) {
        micBtn.addEventListener('click', () => {
          if (state.speakingRecording) {
            Speech.stopListening();
            state.speakingRecording = false;
            renderView();
            return;
          }
          state.speakingInterim = '';
          Speech.startListening({
            lang: 'en-US',
            onStart: () => {
              state.speakingRecording = true;
              renderView();
            },
            onResult: (res) => {
              state.speakingInterim = res.interim || '';
              if (res.finalText) {
                state.speakingTranscript = res.finalText;
                state.speakingResult = Speech.evaluateSpeech(item.phrase, res.finalText);
                state.progress.speakingDone = (state.progress.speakingDone || 0) + 1;
                if (state.speakingResult.score >= 75) {
                  Speech.playChime('success', state.settings.soundEffects);
                  addXp(C.XP_RULES.SPEAKING_GOOD, `Speaking ${state.speakingResult.score}%`);
                } else {
                  addXp(C.XP_RULES.SPEAKING_TRY);
                }
              }
            },
            onError: (_code, message) => {
              state.speakingRecording = false;
              showToast(message, 'warning');
              renderView();
            },
            onEnd: () => {
              state.speakingRecording = false;
              state.speakingInterim = '';
              renderView();
            }
          });
        });
      }

      const checkManual = document.getElementById('speak-check-manual');
      const manualInput = document.getElementById('speak-manual-input');
      if (checkManual && manualInput && item) {
        checkManual.addEventListener('click', () => {
          const val = manualInput.value.trim();
          if (!val) {
            showToast('Ketik atau rekam kalimat terlebih dahulu.', 'warning');
            return;
          }
          state.speakingTranscript = val;
          state.speakingResult = Speech.evaluateSpeech(item.phrase, val);
          state.progress.speakingDone = (state.progress.speakingDone || 0) + 1;
          if (state.speakingResult.score >= 75) {
            Speech.playChime('success', state.settings.soundEffects);
            addXp(C.XP_RULES.SPEAKING_GOOD, `Skor Speaking ${state.speakingResult.score}%`);
          } else {
            addXp(C.XP_RULES.SPEAKING_TRY);
          }
          renderView();
        });
      }

      const prev = document.getElementById('speak-prev');
      if (prev && list.length) prev.addEventListener('click', () => {
        Speech.stopListening();
        state.speakingIndex = (state.speakingIndex - 1 + list.length) % list.length;
        state.speakingResult = null;
        state.speakingTranscript = '';
        renderView();
      });
      const sShuf = document.getElementById('speak-shuffle');
      if (sShuf && list.length) sShuf.addEventListener('click', () => {
        Speech.stopListening();
        Speech.stopSpeaking();
        startPracticeSession('speaking');
        showToast('Urutan frasa Speaking diacak ulang!', 'info');
        renderView();
      });
      const next = document.getElementById('speak-next');
      if (next && list.length) next.addEventListener('click', () => {
        Speech.stopListening();
        state.speakingIndex = (state.speakingIndex + 1) % list.length;
        state.speakingResult = null;
        state.speakingTranscript = '';
        renderView();
      });
    }

    // Writing bindings
    if (state.view === 'writing') {
      const list = getSessionItems('writing');
      const item = list[state.writingIndex];
      const ta = document.getElementById('writing-textarea');
      if (ta && item) {
        ta.addEventListener('input', () => {
          state.writingDrafts[item.id] = ta.value;
          C.safeStorageSet(C.STORAGE_KEYS.WRITING_DRAFTS, state.writingDrafts);
          const wc = document.getElementById('writing-word-count');
          if (wc) {
            wc.innerHTML = `<strong>${countWords(ta.value)}</strong> kata (target ${item.minWords || 30}–${item.maxWords || 150} kata)`;
          }
          const kwWrap = document.getElementById('writing-keywords');
          if (kwWrap) {
            kwWrap.innerHTML = (item.keywords || []).map((kw) => {
              const used = ta.value.toLowerCase().includes(kw.toLowerCase());
              return `<span class="kw-chip ${used ? 'used' : ''}">${escapeHtml(kw)}</span>`;
            }).join('');
          }
        });
      }
      const starterBtn = document.getElementById('writing-use-starter');
      if (starterBtn && item && ta) {
        starterBtn.addEventListener('click', () => {
          if (!ta.value.trim()) {
            ta.value = item.starter || '';
            state.writingDrafts[item.id] = ta.value;
            C.safeStorageSet(C.STORAGE_KEYS.WRITING_DRAFTS, state.writingDrafts);
            ta.dispatchEvent(new Event('input'));
          }
          ta.focus();
        });
      }
      const sampleBtn = document.getElementById('writing-toggle-sample');
      if (sampleBtn) sampleBtn.addEventListener('click', () => {
        state.writingShowSample = !state.writingShowSample;
        renderView();
      });
      const checkBtn = document.getElementById('writing-check-btn');
      if (checkBtn && item) checkBtn.addEventListener('click', () => checkWriting(item));

      const prev = document.getElementById('writing-prev');
      if (prev && list.length) prev.addEventListener('click', () => {
        state.writingIndex = (state.writingIndex - 1 + list.length) % list.length;
        state.writingFeedback = null;
        state.writingShowSample = false;
        renderView();
      });
      const wShuf = document.getElementById('writing-shuffle');
      if (wShuf && list.length) wShuf.addEventListener('click', () => {
        startPracticeSession('writing');
        showToast('Urutan tugas Writing diacak ulang!', 'info');
        renderView();
      });
      const next = document.getElementById('writing-next');
      if (next && list.length) next.addEventListener('click', () => {
        state.writingIndex = (state.writingIndex + 1) % list.length;
        state.writingFeedback = null;
        state.writingShowSample = false;
        renderView();
      });
    }
  }

  function speakWithToast(text, rate) {
    Speech.speak(text, {
      rate: rate || state.settings.speechRate,
      voiceName: state.settings.voiceName,
      onError: (msg) => showToast(msg, 'warning')
    });
  }

  // ---------- Gemini API Integration ----------
  async function callGemini(promptText) {
    const key = (state.settings.apiKey || '').trim();
    if (!key) throw new Error('API Key Gemini belum diisi.');
    const endpoint = C.getGeminiEndpoint(state.settings.model, key);
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: promptText }] }],
        generationConfig: {
          temperature: 0.7
        }
      })
    });
    if (!resp.ok) {
      let detail = `HTTP ${resp.status}`;
      try {
        const errJson = await resp.json();
        if (errJson && errJson.error && errJson.error.message) {
          detail = errJson.error.message;
        }
      } catch (_) {}
      throw new Error(`Gagal menghubungi Gemini API: ${detail}`);
    }
    const data = await resp.json();
    const text =
      data &&
      data.candidates &&
      data.candidates[0] &&
      data.candidates[0].content &&
      data.candidates[0].content.parts &&
      data.candidates[0].content.parts.map((p) => p.text || '').join('\n');
    if (!text) throw new Error('Gemini tidak mengembalikan teks. Coba lagi.');
    return text;
  }

  async function checkWriting(item) {
    const text = (state.writingDrafts[item.id] || '').trim();
    if (countWords(text) < 5) {
      showToast('Tulis minimal 5 kata terlebih dahulu.', 'warning');
      return;
    }

    const hasKey = Boolean(state.settings.apiKey && state.settings.apiKey.trim());
    if (!hasKey) {
      state.writingFeedback = analyzeWritingLocally(text, item);
      state.progress.writingDone = (state.progress.writingDone || 0) + 1;
      addXp(C.XP_RULES.WRITING_SUBMIT, 'Analisis tulisan selesai');
      renderView();
      return;
    }

    state.writingAiLoading = true;
    renderView();
    try {
      const prompt = `Anda adalah penguji TOEFL Writing & tutor bahasa Inggris untuk pembelajar Indonesia.
Tugas: ${item.title} (${item.level})
Instruksi: ${item.prompt}
Tulisan siswa:
"""${text}"""

Berikan evaluasi ringkas namun tajam dalam Bahasa Indonesia dengan format teks rapi (tanpa markdown rumit):
1. Skor estimasi (0-100)
2. Kelebihan utama
3. Koreksi grammar & kosakata (tunjukkan sebelum -> sesudah)
4. Versi perbaikan singkat yang lebih natural.`;
      const reply = await callGemini(prompt);
      state.writingFeedback = {
        title: 'Evaluasi Writing oleh Gemini AI',
        body: reply.trim()
      };
      state.progress.writingDone = (state.progress.writingDone || 0) + 1;
      Speech.playChime('success', state.settings.soundEffects);
      addXp(C.XP_RULES.WRITING_SUBMIT, 'Evaluasi AI selesai');
    } catch (err) {
      showToast(`${err.message} Menampilkan analisis lokal.`, 'warning');
      state.writingFeedback = analyzeWritingLocally(text, item);
    } finally {
      state.writingAiLoading = false;
      renderView();
    }
  }

  // ---------- AI Generator Modal ----------
  function openAiModal(defaultModule) {
    const selectMod = document.getElementById('ai-module-select');
    if (selectMod && defaultModule && C.MODULE_META[defaultModule]) {
      selectMod.value = defaultModule;
    }
    const levelSel = document.getElementById('ai-level-select');
    if (levelSel && state.levelFilter !== 'all') {
      levelSel.value = state.levelFilter;
    }
    const hasKey = Boolean(state.settings.apiKey && state.settings.apiKey.trim());
    document.getElementById('ai-no-key-notice').classList.toggle('hidden', hasKey);
    document.getElementById('ai-error-box').classList.add('hidden');
    document.getElementById('btn-ai-submit').disabled = !hasKey;
    openModal('ai-modal');
  }

  function validateGeneratedItem(moduleId, raw, fallbackLevel) {
    const stamp = `${moduleId[0]}-ai-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    if (!raw || typeof raw !== 'object') return null;
    const level = ['Basic', 'Intermediate', 'TOEFL Prep'].includes(raw.level) ? raw.level : fallbackLevel;

    if (moduleId === 'vocabulary') {
      if (!raw.word || !raw.meaningId) return null;
      return {
        id: stamp,
        word: String(raw.word).trim(),
        phonetic: String(raw.phonetic || '').trim(),
        pos: String(raw.pos || 'word').trim(),
        level,
        category: String(raw.category || 'AI Generated').trim(),
        meaningId: String(raw.meaningId).trim(),
        definitionEn: String(raw.definitionEn || '').trim(),
        example: String(raw.example || '').trim(),
        exampleId: String(raw.exampleId || '').trim(),
        synonyms: Array.isArray(raw.synonyms) ? raw.synonyms.map(String) : []
      };
    }
    if (moduleId === 'reading') {
      if (!raw.question || !Array.isArray(raw.options) || raw.options.length < 4) return null;
      const opts = raw.options.slice(0, OPTION_LETTERS.length).map(String);
      const ans = Math.max(0, Math.min(opts.length - 1, parseInt(raw.answer, 10) || 0));
      return {
        id: stamp,
        level,
        type: String(raw.type || 'AI Quiz'),
        passage: String(raw.passage || ''),
        question: String(raw.question),
        options: opts,
        answer: ans,
        explanation: String(raw.explanation || 'Jawaban benar sesuai kaidah bahasa Inggris.')
      };
    }
    if (moduleId === 'listening') {
      if (!raw.transcript || !raw.question || !Array.isArray(raw.options) || raw.options.length < 4) return null;
      const opts = raw.options.slice(0, OPTION_LETTERS.length).map(String);
      const ans = Math.max(0, Math.min(opts.length - 1, parseInt(raw.answer, 10) || 0));
      return {
        id: stamp,
        level,
        title: String(raw.title || 'AI Listening Practice'),
        category: String(raw.category || 'AI Audio'),
        transcript: String(raw.transcript),
        question: String(raw.question),
        options: opts,
        answer: ans,
        explanation: String(raw.explanation || ''),
        tip: String(raw.tip || '')
      };
    }
    if (moduleId === 'speaking') {
      if (!raw.phrase) return null;
      return {
        id: stamp,
        level,
        scenario: String(raw.scenario || 'AI Speaking'),
        phrase: String(raw.phrase),
        phonetic: String(raw.phonetic || ''),
        meaningId: String(raw.meaningId || ''),
        tip: String(raw.tip || '')
      };
    }
    if (moduleId === 'writing') {
      if (!raw.title || !raw.prompt) return null;
      return {
        id: stamp,
        level,
        type: String(raw.type || 'AI Writing'),
        title: String(raw.title),
        prompt: String(raw.prompt),
        minWords: Number(raw.minWords) || 40,
        maxWords: Number(raw.maxWords) || 160,
        keywords: Array.isArray(raw.keywords) ? raw.keywords.map(String) : [],
        starter: String(raw.starter || ''),
        sampleAnswer: String(raw.sampleAnswer || '')
      };
    }
    return null;
  }

  async function handleAiGenerateSubmit(e) {
    e.preventDefault();
    const moduleId = document.getElementById('ai-module-select').value;
    const level = document.getElementById('ai-level-select').value;
    const count = parseInt(document.getElementById('ai-count-select').value, 10) || 5;
    const topic = document.getElementById('ai-topic-input').value.trim();
    const errBox = document.getElementById('ai-error-box');
    const spinner = document.getElementById('ai-spinner');
    const submitBtn = document.getElementById('btn-ai-submit');
    const label = document.getElementById('ai-submit-label');

    errBox.classList.add('hidden');
    spinner.classList.remove('hidden');
    label.textContent = 'Menghubungi Gemini...';
    submitBtn.disabled = true;

    try {
      const prompt = C.buildGenerationPrompt(moduleId, level, count, topic);
      const raw = await callGemini(prompt);
      const arr = C.extractJsonArray(raw);
      let cleanItems = arr.map((x) => validateGeneratedItem(moduleId, x, level)).filter(Boolean);
      if (moduleId === 'vocabulary') {
        const existingWords = new Set(getModuleItems('vocabulary', true).map((v) => String(v.word || '').trim().toLowerCase()));
        cleanItems = cleanItems.filter((item) => {
          const key = item.word.trim().toLowerCase();
          if (!key || existingWords.has(key)) return false;
          existingWords.add(key);
          return true;
        });
      }
      if (cleanItems.length === 0) {
        throw new Error(
          moduleId === 'vocabulary'
            ? 'Semua kata dari AI sudah ada di bank kosakata. Coba topik lain.'
            : 'Item yang dihasilkan AI belum sesuai format. Silakan coba lagi.'
        );
      }
      if (!Array.isArray(state.customData[moduleId])) state.customData[moduleId] = [];
      state.customData[moduleId].push(...cleanItems);
      state.progress.aiGeneratedCount = (state.progress.aiGeneratedCount || 0) + cleanItems.length;
      saveCustomData();
      saveProgress();
      closeModal('ai-modal');
      Speech.playChime('success', state.settings.soundEffects);
      addXp(C.XP_RULES.AI_GENERATE, `${cleanItems.length} soal AI baru disimpan permanen`);

      // Navigate to the generated module; newly added items appear first in a shuffled session
      state.levelFilter = level;
      const newIds = cleanItems.map((x) => x.id);
      if (moduleId === 'vocabulary') {
        state.vocabSearch = '';
        state.vocabOnlyUnmastered = false;
        state.vocabFlipped = false;
        state.vocabIndex = Math.max(0, getFilteredVocab().length - cleanItems.length);
      }
      if (moduleId === 'reading') {
        state.readingSubFilter = 'all';
      }
      navigate(moduleId, newIds);
    } catch (err) {
      errBox.textContent = err.message || 'Terjadi kesalahan saat generate soal.';
      errBox.classList.remove('hidden');
    } finally {
      spinner.classList.add('hidden');
      label.textContent = 'Buat Soal Sekarang';
      submitBtn.disabled = !(state.settings.apiKey && state.settings.apiKey.trim());
    }
  }

  function addBonusOfflinePack() {
    const moduleId = document.getElementById('ai-module-select').value;
    const pack = (state.bonusPacks && state.bonusPacks[moduleId]) || [];
    const existingIds = new Set((state.customData[moduleId] || []).map((x) => x.id));
    const toAdd = pack
      .filter((x) => !existingIds.has(x.id))
      .map((x) => {
        const copy = Object.assign({}, x);
        delete copy.isBonus;
        return copy;
      });
    if (toAdd.length === 0) {
      showToast('Paket bonus offline untuk modul ini sudah ditambahkan sebelumnya.', 'warning');
      return;
    }
    state.customData[moduleId].push(...toAdd);
    saveCustomData();
    closeModal('ai-modal');
    showToast(`${toAdd.length} item bonus offline ditambahkan ke modul ${C.MODULE_META[moduleId].label}!`, 'success');
    if (moduleId === 'reading') state.readingSubFilter = 'all';
    navigate(moduleId, toAdd.map((x) => x.id));
  }

  // ---------- Word Popup Dictionary ----------
  function openWordPopup(word) {
    const clean = Speech.normalizeWord(word);
    if (!clean) return;
    const info = lookupWordLocal(clean);
    state.activeWord = info || {
      word: clean,
      phonetic: '',
      pos: 'word',
      meaningId: 'Belum ada di kamus offline. Klik "Cari via AI" jika API Key aktif.',
      example: '',
      exampleId: '',
      source: 'unknown'
    };

    document.getElementById('wp-word').textContent = state.activeWord.word;
    document.getElementById('wp-pos').textContent = state.activeWord.pos || 'word';
    document.getElementById('wp-phonetic').textContent = state.activeWord.phonetic || '';
    document.getElementById('wp-meaning').textContent = state.activeWord.meaningId;

    const exWrap = document.getElementById('wp-example-wrap');
    if (state.activeWord.example) {
      document.getElementById('wp-example').textContent = `"${state.activeWord.example}"`;
      document.getElementById('wp-example-id').textContent = state.activeWord.exampleId || '';
      exWrap.classList.remove('hidden');
    } else {
      exWrap.classList.add('hidden');
    }

    const aiBtn = document.getElementById('btn-wp-ai');
    aiBtn.disabled = !(state.settings.apiKey && state.settings.apiKey.trim());
    aiBtn.title = aiBtn.disabled ? 'Isi API Key Gemini di Pengaturan untuk mengaktifkan' : 'Cari arti detail dengan Gemini AI';

    openModal('word-popup');
  }

  async function lookupWordViaAi() {
    if (!state.activeWord) return;
    const aiBtn = document.getElementById('btn-wp-ai');
    aiBtn.disabled = true;
    aiBtn.textContent = 'Mencari...';
    try {
      const prompt = `Berikan arti kata bahasa Inggris "${state.activeWord.word}" untuk pembelajar Indonesia dalam JSON object SAJA:
{"word":"${state.activeWord.word}","phonetic":"/IPA/","pos":"noun|verb|adj|adv","meaningId":"arti singkat","example":"1 kalimat contoh bahasa Inggris","exampleId":"terjemahan contoh"}`;
      const raw = await callGemini(prompt);
      const obj = C.extractJsonObject(raw);
      state.activeWord = {
        word: String(obj.word || state.activeWord.word),
        phonetic: String(obj.phonetic || ''),
        pos: String(obj.pos || 'word'),
        meaningId: String(obj.meaningId || '-'),
        example: String(obj.example || ''),
        exampleId: String(obj.exampleId || ''),
        source: 'ai'
      };
      document.getElementById('wp-pos').textContent = state.activeWord.pos;
      document.getElementById('wp-phonetic').textContent = state.activeWord.phonetic;
      document.getElementById('wp-meaning').textContent = state.activeWord.meaningId;
      if (state.activeWord.example) {
        document.getElementById('wp-example').textContent = `"${state.activeWord.example}"`;
        document.getElementById('wp-example-id').textContent = state.activeWord.exampleId;
        document.getElementById('wp-example-wrap').classList.remove('hidden');
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      aiBtn.textContent = 'Cari via AI';
      aiBtn.disabled = !(state.settings.apiKey && state.settings.apiKey.trim());
    }
  }

  function savePopupWordToVocab() {
    if (!state.activeWord) return;
    const wordLower = state.activeWord.word.toLowerCase();
    const exists = getModuleItems('vocabulary', true).some((v) => v.word.toLowerCase() === wordLower);
    if (exists) {
      showToast(`"${state.activeWord.word}" sudah ada di Bank Kosakata.`, 'warning');
      return;
    }
    state.customData.vocabulary.push({
      id: `v-saved-${Date.now()}`,
      word: state.activeWord.word,
      phonetic: state.activeWord.phonetic || '',
      pos: state.activeWord.pos || 'word',
      level: state.levelFilter === 'all' ? 'Intermediate' : state.levelFilter,
      category: 'Saved Word',
      meaningId: state.activeWord.source === 'unknown' ? '(Tambahkan arti via Edit/AI)' : state.activeWord.meaningId,
      definitionEn: '',
      example: state.activeWord.example || '',
      exampleId: state.activeWord.exampleId || '',
      synonyms: []
    });
    saveCustomData();
    closeModal('word-popup');
    showToast(`"${state.activeWord.word}" disimpan ke Kosakata!`, 'success');
  }

  // ---------- Settings Modal ----------
  function populateVoicesDropdown() {
    const sel = document.getElementById('set-voice');
    if (!sel) return;
    const voices = Speech.getVoices();
    if (!voices.length) {
      sel.innerHTML = '<option value="">Default Browser (TTS)</option>';
      return;
    }
    sel.innerHTML = '<option value="">Otomatis (Suara Inggris Terbaik)</option>' +
      voices.map((v) => `<option value="${escapeHtml(v.name)}">${escapeHtml(v.name)} (${escapeHtml(v.lang)})</option>`).join('');
    sel.value = state.settings.voiceName || '';
  }

  function openSettingsModal() {
    const modelSel = document.getElementById('set-model');
    modelSel.innerHTML = C.GEMINI_MODELS.map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label)}</option>`).join('');

    document.getElementById('set-api-key').value = state.settings.apiKey || '';
    modelSel.value = state.settings.model || C.DEFAULT_SETTINGS.model;
    document.getElementById('set-default-level').value = state.settings.defaultLevel || 'all';
    document.getElementById('set-rate').value = state.settings.speechRate || 0.95;
    document.getElementById('set-rate-label').textContent = `${Number(state.settings.speechRate || 0.95).toFixed(2)}x`;
    document.getElementById('set-sfx').checked = state.settings.soundEffects !== false;
    document.getElementById('api-test-result').textContent = '';

    populateVoicesDropdown();

    document.getElementById('compat-badges').innerHTML = `
      <span class="badge ${Speech.hasTTS ? 'badge-success' : 'badge-intermediate'}">Text-to-Speech: ${Speech.hasTTS ? 'Tersedia' : 'Tidak Didukung'}</span>
      <span class="badge ${Speech.hasSTT ? 'badge-success' : 'badge-intermediate'}">SpeechRecognition: ${Speech.hasSTT ? 'Tersedia' : 'Mode Fallback'}</span>
    `;
    openModal('settings-modal');
  }

  // ---------- Focus Timer ----------
  function formatClock(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function syncTimerUi() {
    const text = formatClock(state.focusRemaining);
    const disp = document.getElementById('timer-display');
    const top = document.getElementById('topbar-timer-label');
    const topBtn = document.getElementById('btn-open-timer');
    const startBtn = document.getElementById('btn-timer-start');
    if (disp) disp.textContent = text;
    if (top) top.textContent = state.focusRunning ? text : 'Timer';
    if (topBtn) topBtn.classList.toggle('running', state.focusRunning);
    if (startBtn) startBtn.textContent = state.focusRunning ? 'Jeda' : 'Mulai';
  }

  function toggleFocusTimer() {
    if (state.focusRunning) {
      clearInterval(state.focusHandle);
      state.focusHandle = null;
      state.focusRunning = false;
      syncTimerUi();
      return;
    }
    if (state.focusRemaining <= 0) state.focusRemaining = state.focusMinutes * 60;
    state.focusRunning = true;
    state.focusHandle = setInterval(() => {
      state.focusRemaining--;
      if (state.focusRemaining <= 0) {
        clearInterval(state.focusHandle);
        state.focusHandle = null;
        state.focusRunning = false;
        state.focusRemaining = 0;
        Speech.playChime('timer', state.settings.soundEffects);
        showToast('Sesi fokus selesai! Istirahat sebentar ya.', 'success');
      }
      syncTimerUi();
    }, 1000);
    syncTimerUi();
  }

  // ---------- Init & Global Listeners ----------
  function bindGlobalListeners() {
    // Nav items (sidebar & mobile bottom nav)
    document.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.dataset.view));
    });

    // Topbar buttons
    document.getElementById('btn-theme-toggle').addEventListener('click', () => {
      const next = state.settings.theme === 'dark' ? 'light' : 'dark';
      state.settings = C.saveSettings({ theme: next });
      applyTheme(next);
    });
    document.getElementById('btn-open-settings').addEventListener('click', openSettingsModal);
    document.getElementById('btn-open-timer').addEventListener('click', () => {
      syncTimerUi();
      openModal('timer-modal');
    });

    // Modal close buttons & backdrop click
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) bd.classList.add('hidden');
      });
    });

    // ESC key closes open modal; Space flips flashcard when in vocabulary
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((m) => m.classList.add('hidden'));
      } else if (e.key === ' ' && state.view === 'vocabulary') {
        const tag = (document.activeElement && document.activeElement.tagName) || '';
        if (!['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(tag)) {
          e.preventDefault();
          const card = document.getElementById('vocab-flashcard');
          if (card) card.click();
        }
      }
    });

    // AI Modal bindings
    document.getElementById('ai-generate-form').addEventListener('submit', handleAiGenerateSubmit);
    document.getElementById('btn-ai-open-settings').addEventListener('click', () => {
      closeModal('ai-modal');
      openSettingsModal();
    });
    document.getElementById('btn-ai-add-bonus').addEventListener('click', addBonusOfflinePack);

    // Settings bindings
    document.getElementById('btn-toggle-key').addEventListener('click', () => {
      const inp = document.getElementById('set-api-key');
      const btn = document.getElementById('btn-toggle-key');
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Sembunyi' : 'Lihat';
    });
    document.getElementById('set-rate').addEventListener('input', (e) => {
      document.getElementById('set-rate-label').textContent = `${Number(e.target.value).toFixed(2)}x`;
    });
    document.getElementById('btn-save-settings').addEventListener('click', () => {
      const next = C.saveSettings({
        apiKey: document.getElementById('set-api-key').value.trim(),
        model: document.getElementById('set-model').value,
        defaultLevel: document.getElementById('set-default-level').value,
        voiceName: document.getElementById('set-voice').value,
        speechRate: Number(document.getElementById('set-rate').value) || 0.95,
        soundEffects: document.getElementById('set-sfx').checked
      });
      state.settings = next;
      state.levelFilter = next.defaultLevel;
      if (PRACTICE_MODULES.includes(state.view)) startPracticeSession(state.view);
      updateSidebarMeta();
      closeModal('settings-modal');
      showToast('Pengaturan berhasil disimpan!', 'success');
      renderView();
    });
    document.getElementById('btn-test-api').addEventListener('click', async () => {
      const resEl = document.getElementById('api-test-result');
      const tempKey = document.getElementById('set-api-key').value.trim();
      const tempModel = document.getElementById('set-model').value;
      if (!tempKey) {
        resEl.textContent = 'Isi API Key terlebih dahulu.';
        return;
      }
      resEl.textContent = 'Menguji koneksi...';
      try {
        const endpoint = C.getGeminiEndpoint(tempModel, tempKey);
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: 'Balas dengan satu kata: OK' }] }] })
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        resEl.textContent = 'Koneksi berhasil!';
        showToast('Gemini API Key valid & siap digunakan!', 'success');
      } catch (err) {
        resEl.textContent = `Gagal (${err.message})`;
        showToast('Koneksi gagal. Periksa kembali API Key atau jaringan.', 'error');
      }
    });

    // Export / Import / Reset
    document.getElementById('btn-export-data').addEventListener('click', () => {
      const payload = {
        app: C.APP_NAME,
        version: C.APP_VERSION,
        exportedAt: new Date().toISOString(),
        progress: state.progress,
        customData: state.customData,
        vocabState: state.vocabState,
        writingDrafts: state.writingDrafts
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `linguaflow-backup-${todayStr()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Cadangan JSON berhasil diunduh.', 'success');
    });

    document.getElementById('input-import-data').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (parsed.progress) { state.progress = parsed.progress; saveProgress(); }
          if (parsed.customData) { state.customData = Object.assign(loadCustomData(), parsed.customData); saveCustomData(); }
          if (parsed.vocabState) { state.vocabState = parsed.vocabState; C.safeStorageSet(C.STORAGE_KEYS.VOCAB_STATE, state.vocabState); }
          if (parsed.writingDrafts) { state.writingDrafts = parsed.writingDrafts; C.safeStorageSet(C.STORAGE_KEYS.WRITING_DRAFTS, state.writingDrafts); }
          if (PRACTICE_MODULES.includes(state.view)) startPracticeSession(state.view);
          showToast('Data cadangan berhasil dipulihkan!', 'success');
          renderView();
        } catch (_) {
          showToast('File JSON tidak valid.', 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    document.getElementById('btn-reset-data').addEventListener('click', () => {
      askConfirm(
        'Reset Semua Progres?',
        'XP, streak, kata hafal, draf tulisan, dan soal tambahan AI akan dihapus dari browser ini.',
        () => {
          state.progress = { xp: 0, streak: 1, lastStudyDate: todayStr(), quizAnswered: 0, quizCorrect: 0, listeningDone: 0, speakingDone: 0, writingDone: 0, aiGeneratedCount: 0 };
          state.customData = { vocabulary: [], reading: [], listening: [], speaking: [], writing: [] };
          state.vocabState = {};
          state.writingDrafts = {};
          saveProgress();
          saveCustomData();
          C.safeStorageSet(C.STORAGE_KEYS.VOCAB_STATE, {});
          C.safeStorageSet(C.STORAGE_KEYS.WRITING_DRAFTS, {});
          if (PRACTICE_MODULES.includes(state.view)) startPracticeSession(state.view);
          closeModal('settings-modal');
          showToast('Seluruh progres berhasil direset.', 'success');
          renderView();
        }
      );
    });

    // Confirm modal OK
    document.getElementById('btn-confirm-ok').addEventListener('click', () => {
      const cb = state.confirmCallback;
      state.confirmCallback = null;
      closeModal('confirm-modal');
      if (typeof cb === 'function') cb();
    });

    // Timer modal bindings
    document.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.focusRunning) toggleFocusTimer();
        state.focusMinutes = Number(btn.dataset.preset);
        state.focusRemaining = state.focusMinutes * 60;
        document.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('active', b === btn));
        syncTimerUi();
      });
    });
    document.getElementById('btn-timer-start').addEventListener('click', toggleFocusTimer);
    document.getElementById('btn-timer-reset').addEventListener('click', () => {
      if (state.focusRunning) toggleFocusTimer();
      state.focusRemaining = state.focusMinutes * 60;
      syncTimerUi();
    });

    // Word popup bindings
    document.getElementById('btn-wp-listen').addEventListener('click', () => {
      if (state.activeWord) speakWithToast(state.activeWord.word, state.settings.speechRate);
    });
    document.getElementById('btn-wp-ai').addEventListener('click', lookupWordViaAi);
    document.getElementById('btn-wp-save').addEventListener('click', savePopupWordToVocab);

    // PWA install prompt
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      const btn = document.getElementById('btn-pwa-install');
      if (btn) btn.classList.remove('hidden');
    });
    document.getElementById('btn-pwa-install').addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      try {
        await state.deferredInstallPrompt.userChoice;
      } catch (_) {}
      state.deferredInstallPrompt = null;
      document.getElementById('btn-pwa-install').classList.add('hidden');
    });

    // Voices late loading callback
    window.onVoicesUpdated = () => {
      if (!document.getElementById('settings-modal').classList.contains('hidden')) {
        populateVoicesDropdown();
      }
    };
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Silent fallback in dev/unsupported contexts
      });
    }
  }

  async function init() {
    applyTheme(state.settings.theme);
    updateSidebarMeta();
    bindGlobalListeners();
    syncTimerUi();
    navigate('dashboard');
    registerServiceWorker();
    await loadBaseJsonData();
    renderView();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
