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
    learn: './data/learn.json',
    vocabulary: './data/vocab.json',
    reading: './data/reading.json',
    structure: './data/structure.json',
    listening: './data/listening.json',
    speaking: './data/speaking.json',
    writing: './data/writing.json',
    dictionary: './data/dictionary.json',
    skillsStructure: './data/skills_structure.json',
    skillsListening: './data/skills_listening.json',
    listeningSampleQuiz: './data/listening_sample_quiz.json',
    skillsWriting: './data/skills_writing.json'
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
    vocabAutoFillLoading: {},
    vocabAutoFillError: {},

    learnViewDay: 1,

    // Skill-based TOEFL Learning Path & Quiz state
    skillsStructure: null,
    skillsListening: null,
    skillsWriting: null,
    pathPartFilter: 'all',
    activeSkillId: 'str_01',
    activeSkillQuiz: null,
    activeSkillQuizAnswers: {},
    activeSkillQuizLoading: false,
    activeSkillQuizError: '',
    activeSkillQuizSaved: false,
    activeSkillQuizShowPanel: false,

    // New Listening (Longman 2001 Part A/B/C) state
    listeningPartTab: 'A',
    listeningSkillId: 'lis_01',
    listeningQuizIdx: 0,
    listeningSkillSelected: null,
    listeningSkillShowTranscript: false,
    listeningSkillPlayingTurn: -1,
    listeningSkillAiLoading: false,

    // New Writing (Longman 2001 3 stages + essay prompt bank) state
    writingStageTab: 'Before Writing',
    writingPromptId: 'wp_01',
    writingEssayDrafts: C.safeStorageGet('toefl_essay_drafts', {}),
    writingEssayFeedback: null,
    writingEssayLoading: false,

    // Speaking iBT bonus prep/speak timer
    speakingTimerPhase: 'idle',
    speakingTimerPrepSec: 15,
    speakingTimerSpeakSec: 45,
    speakingTimerRemaining: 0,
    speakingTimerHandle: null,

    missionMode: {
      vocabulary: false,
      reading: false,
      listening: false,
      speaking: false,
      writing: false
    },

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

    // Midnight rollover watcher
    dateCheckHandle: null,

    // Popup & confirm
    activeWord: null,
    confirmCallback: null,
    deferredInstallPrompt: null,

    // Base data loaded via fetch() from ./data/*.json
    dataLoading: true,
    dataError: '',
    dataFailedFiles: [],
    baseData: {
      learn: [],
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
    vocabEnrich: loadVocabEnrich(),
    writingDrafts: C.safeStorageGet(C.STORAGE_KEYS.WRITING_DRAFTS, {}),
    errorLog: loadErrorLog(),
    learnState: loadLearnState(),
    streakState: loadStreakState(),
    badges: C.safeStorageGet(C.STORAGE_KEYS.BADGES, {}),
    dailyMission: C.safeStorageGet(C.STORAGE_KEYS.DAILY_MISSION, null)
  };

  state.levelFilter = state.settings.defaultLevel || 'all';
  state.listeningRate = Number(state.settings.speechRate) || 0.95;

  function loadProgress() {
    const def = {
      xp: 0,
      streak: 0,
      lastStudyDate: todayStr(),
      quizAnswered: 0,
      quizCorrect: 0,
      listeningDone: 0,
      speakingDone: 0,
      writingDone: 0,
      aiGeneratedCount: 0
    };
    const saved = C.safeStorageGet(C.STORAGE_KEYS.PROGRESS, null);
    return Object.assign({}, def, saved || {});
  }

  function loadCustomData() {
    const def = { vocabulary: [], reading: [], listening: [], speaking: [], writing: [] };
    const saved = C.safeStorageGet(C.STORAGE_KEYS.CUSTOM_DATA, null);
    return Object.assign({}, def, saved || {});
  }

  function loadVocabEnrich() {
    const saved = C.safeStorageGet(C.STORAGE_KEYS.VOCAB_ENRICH, null);
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  }

  function saveVocabEnrich() {
    const saved = C.safeStorageSet(C.STORAGE_KEYS.VOCAB_ENRICH, state.vocabEnrich);
    if (!saved) {
      showToast('Gagal menyimpan hasil Auto-Fill ke localStorage.', 'warning');
    }
    return saved;
  }

  function isBlankText(val) {
    return !String(val == null ? '' : val).trim();
  }

  function cleanSynonymsList(syns) {
    if (!Array.isArray(syns)) return [];
    return syns
      .map((s) => String(s == null ? '' : s).trim())
      .filter((s) => s && s !== '-' && s !== '—');
  }

  function mergeVocabEnrichment(item) {
    if (!item || typeof item !== 'object') return item;
    const key = item.id || String(item.word || '').toLowerCase();
    const cached = state.vocabEnrich && (state.vocabEnrich[key] || state.vocabEnrich[String(item.word || '').toLowerCase()]);
    if (!cached || typeof cached !== 'object') return item;
    const baseSyns = cleanSynonymsList(item.synonyms);
    const cachedSyns = cleanSynonymsList(cached.synonyms);
    return Object.assign({}, item, {
      phonetic: isBlankText(item.phonetic) ? (cached.phonetic || '') : item.phonetic,
      pos: isBlankText(item.pos) ? (cached.pos || '') : item.pos,
      meaningId: isBlankText(item.meaningId) ? (cached.meaningId || '') : item.meaningId,
      definitionEn: isBlankText(item.definitionEn) ? (cached.definitionEn || '') : item.definitionEn,
      example: isBlankText(item.example) ? (cached.example || '') : item.example,
      exampleId: isBlankText(item.exampleId) ? (cached.exampleId || '') : item.exampleId,
      synonyms: baseSyns.length > 0 ? baseSyns : cachedSyns
    });
  }

  function vocabNeedsAutoFill(item) {
    if (!item) return false;
    const merged = mergeVocabEnrichment(item);
    const noMeaning = isBlankText(merged.meaningId);
    const noExample = isBlankText(merged.example);
    const noSynonyms = cleanSynonymsList(merged.synonyms).length === 0;
    // Trigger even if meaningId is already filled whenever example or synonyms are empty/dash
    return noMeaning || noExample || noSynonyms;
  }

  function loadErrorLog() {
    const saved = C.safeStorageGet(C.STORAGE_KEYS.ERROR_LOG, null);
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  }

  function loadLearnState() {
    const def = {
      currentDay: 1,
      completedDays: {},
      lastAdvancedDate: ''
    };
    const saved = C.safeStorageGet(C.STORAGE_KEYS.LEARN_STATE, null);
    return Object.assign({}, def, saved || {}, {
      completedDays: (saved && saved.completedDays && typeof saved.completedDays === 'object') ? saved.completedDays : {}
    });
  }

  function loadStreakState() {
    const def = {
      minimalStreak: 0,
      bestMinimalStreak: 0,
      lastMinimalDate: '',
      fullStreak: 0,
      bestFullStreak: 0,
      lastFullDate: '',
      history: {}
    };
    const saved = C.safeStorageGet(C.STORAGE_KEYS.STREAK_STATE, null);
    const merged = Object.assign({}, def, saved || {}, {
      history: (saved && saved.history && typeof saved.history === 'object') ? saved.history : {}
    });
    syncStreakContinuity(merged);
    return merged;
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function dateOffsetStr(daysAgo) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - daysAgo);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function diffCalendarDays(fromStr, toStr) {
    if (!fromStr || !toStr) return 9999;
    const prev = new Date(fromStr + 'T00:00:00');
    const cur = new Date(toStr + 'T00:00:00');
    return Math.round((cur - prev) / 86400000);
  }

  function syncStreakContinuity(ss) {
    const today = todayStr();
    if (ss.lastMinimalDate && diffCalendarDays(ss.lastMinimalDate, today) > 1) {
      ss.minimalStreak = 0;
    }
    if (ss.lastFullDate && diffCalendarDays(ss.lastFullDate, today) > 1) {
      ss.fullStreak = 0;
    }
  }

  function saveStreakState() {
    C.safeStorageSet(C.STORAGE_KEYS.STREAK_STATE, state.streakState);
  }

  function saveErrorLog() {
    C.safeStorageSet(C.STORAGE_KEYS.ERROR_LOG, state.errorLog);
  }

  function saveLearnState() {
    C.safeStorageSet(C.STORAGE_KEYS.LEARN_STATE, state.learnState);
  }

  function saveDailyMission() {
    if (state.dailyMission) {
      C.safeStorageSet(C.STORAGE_KEYS.DAILY_MISSION, state.dailyMission);
    }
  }

  function unlockBadge(badgeId) {
    if (state.badges[badgeId]) return;
    const def = (C.BADGE_DEFS || []).find((b) => b.id === badgeId);
    if (!def) return;
    state.badges[badgeId] = { unlockedAt: todayStr() };
    C.safeStorageSet(C.STORAGE_KEYS.BADGES, state.badges);
    showToast(`Badge Baru Terbuka: ${def.icon} ${def.title}!`, 'success');
  }

  function saveProgress() {
    state.progress.streak = state.streakState.minimalStreak || 0;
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

  // ---------- Error Log Tracker ----------
  function inferSkillFromItem(item, moduleId) {
    if (moduleId === 'listening') return 'Listening';
    if (moduleId === 'speaking') return 'Speaking';
    if (moduleId === 'writing') return 'Writing';
    if (item && (item.type === 'Reading Comprehension' || item.sourceFile === 'reading')) return 'Reading';
    return 'Grammar';
  }

  function recordQuizOutcome(moduleId, item, isCorrect) {
    if (!item || !item.id) return;
    const id = item.id;
    if (isCorrect) {
      if (state.errorLog[id]) {
        state.errorLog[id].rightAfterWrong = (state.errorLog[id].rightAfterWrong || 0) + 1;
        if (state.errorLog[id].rightAfterWrong >= 2) {
          delete state.errorLog[id];
        }
        saveErrorLog();
      }
      return;
    }
    const existing = state.errorLog[id];
    const skill = inferSkillFromItem(item, moduleId);
    const topic = item.type || item.category || skill;
    state.errorLog[id] = {
      id,
      module: moduleId,
      skill,
      topic,
      question: String(item.question || item.title || '').slice(0, 140),
      wrongCount: existing ? (existing.wrongCount || 1) + 1 : 1,
      rightAfterWrong: 0,
      lastWrongAt: todayStr()
    };
    saveErrorLog();
  }

  function getWeaknessSummary() {
    const entries = Object.values(state.errorLog || {});
    const bySkill = {};
    const byTopic = {};
    entries.forEach((e) => {
      const w = e.wrongCount || 1;
      bySkill[e.skill] = (bySkill[e.skill] || 0) + w;
      byTopic[e.topic] = (byTopic[e.topic] || 0) + w;
    });
    const topSkill = Object.entries(bySkill).sort((a, b) => b[1] - a[1])[0] || null;
    const topTopic = Object.entries(byTopic).sort((a, b) => b[1] - a[1])[0] || null;
    return {
      totalItems: entries.length,
      totalErrors: entries.reduce((sum, e) => sum + (e.wrongCount || 1), 0),
      bySkill,
      byTopic,
      topSkill: topSkill ? { name: topSkill[0], count: topSkill[1] } : null,
      topTopic: topTopic ? { name: topTopic[0], count: topTopic[1] } : null,
      entries: entries.sort((a, b) => (b.wrongCount || 1) - (a.wrongCount || 1))
    };
  }

  // ---------- Daily Mission Package & Infinite Mastery ----------
  function getLearnItemByDay(dayNum) {
    const list = state.baseData.learn || [];
    if (!list.length) return null;
    const clamped = Math.max(1, Math.min(list.length, Number(dayNum) || 1));
    return list.find((x) => x.day === clamped) || list[clamped - 1] || list[0];
  }

  function pickInfiniteLearnDay() {
    const learnList = state.baseData.learn || [];
    if (!learnList.length) return { day: 1, reason: 'Review Acak Infinite Mastery' };
    const weak = getWeaknessSummary();
    if (weak.topTopic) {
      const kw = weak.topTopic.name.toLowerCase();
      const topicHits = learnList.filter((l) => {
        const hay = `${l.title} ${l.summary} ${(l.points || []).join(' ')} ${l.skill}`.toLowerCase();
        if (kw.includes('written expression')) return hay.includes('written expression') || l.skill === 'Grammar';
        if (kw.includes('part a')) return hay.includes('part a') || hay.includes('idiom') || l.skill === 'Listening';
        if (kw.includes('academic talk')) return hay.includes('lecture') || hay.includes('academic') || l.skill === 'Listening';
        if (kw.includes('reading')) return l.skill === 'Reading';
        return hay.includes(kw);
      });
      if (topicHits.length > 0) {
        const chosen = topicHits[Math.floor(Math.random() * topicHits.length)];
        return {
          day: chosen.day,
          reason: `Review Error Log: ${weak.topTopic.name} (${weak.topTopic.count}× salah)`
        };
      }
    }
    if (weak.topSkill) {
      const skillHits = learnList.filter((l) => l.skill === weak.topSkill.name);
      if (skillHits.length > 0) {
        const chosen = skillHits[Math.floor(Math.random() * skillHits.length)];
        return {
          day: chosen.day,
          reason: `Review Topik Lemah: ${weak.topSkill.name} (${weak.topSkill.count}× salah)`
        };
      }
    }
    const chosen = learnList[Math.floor(Math.random() * learnList.length)];
    return {
      day: chosen.day,
      reason: 'Infinite Mastery: Penguatan Acak (Error Log Bersih!)'
    };
  }

  function pickUniqueIds(primaryList, fallbackList, count, excludeIds) {
    const excl = new Set(excludeIds || []);
    const picked = [];
    const seen = new Set();
    const takeFrom = (arr) => {
      for (const item of shuffleArray(arr)) {
        if (picked.length >= count) break;
        if (!item || !item.id || seen.has(item.id) || excl.has(item.id)) continue;
        seen.add(item.id);
        picked.push(item.id);
      }
    };
    takeFrom(primaryList);
    if (picked.length < count) takeFrom(fallbackList);
    if (picked.length < count) {
      // Allow previously excluded items if pool is smaller than count
      for (const item of shuffleArray(primaryList.concat(fallbackList))) {
        if (picked.length >= count) break;
        if (!item || !item.id || seen.has(item.id)) continue;
        seen.add(item.id);
        picked.push(item.id);
      }
    }
    return picked;
  }

  function generateDailyVocabIds(prevIds) {
    const all = getModuleItems('vocabulary', true);
    const toeflUnmastered = all.filter((v) =>
      (v.level === 'TOEFL Prep' || String(v.id || '').startsWith('v-nawl-')) && !state.vocabState[v.id]
    );
    const toeflAll = all.filter((v) => v.level === 'TOEFL Prep' || String(v.id || '').startsWith('v-nawl-'));
    const interUnmastered = all.filter((v) => v.level !== 'TOEFL Prep' && !state.vocabState[v.id]);
    const picked = pickUniqueIds(toeflUnmastered, toeflAll, C.MISSION_TARGETS.vocab, prevIds);
    if (picked.length < C.MISSION_TARGETS.vocab) {
      const more = pickUniqueIds(interUnmastered, all, C.MISSION_TARGETS.vocab - picked.length, picked);
      return picked.concat(more);
    }
    return picked;
  }

  function generateDailyQuizIds(prevIds) {
    const allReading = getModuleItems('reading', true);
    const isReading = (x) => x.sourceFile === 'reading' || x.type === 'Reading Comprehension';
    const isWE = (x) => x.type === 'Written Expression';
    const isStruct = (x) => !isReading(x) && !isWE(x);

    const errorIds = new Set(Object.keys(state.errorLog || {}));
    const sortToeflAndErrors = (arr) => {
      const errs = shuffleArray(arr.filter((x) => errorIds.has(x.id)));
      const toefl = shuffleArray(arr.filter((x) => !errorIds.has(x.id) && x.level === 'TOEFL Prep'));
      const rest = shuffleArray(arr.filter((x) => !errorIds.has(x.id) && x.level !== 'TOEFL Prep'));
      return errs.concat(toefl, rest);
    };

    const chosen = [];
    const seen = new Set();
    const take = (arr, limit) => {
      let added = 0;
      for (const item of arr) {
        if (added >= limit || chosen.length >= C.MISSION_TARGETS.quiz) break;
        if (!item || !item.id || seen.has(item.id)) continue;
        seen.add(item.id);
        chosen.push(item.id);
        added++;
      }
    };

    // Aim for 4 Reading + 3 Written Expression + 3 Structure (10 total)
    take(sortToeflAndErrors(allReading.filter(isReading)), 4);
    take(sortToeflAndErrors(allReading.filter(isWE)), 3);
    take(sortToeflAndErrors(allReading.filter(isStruct)), 3);
    // Backfill to 10 if any bucket had fewer items
    if (chosen.length < C.MISSION_TARGETS.quiz) {
      take(sortToeflAndErrors(allReading), C.MISSION_TARGETS.quiz - chosen.length);
    }
    return shuffleArray(chosen);
  }

  function generateDailyListeningIds(prevIds) {
    const all = getModuleItems('listening', true);
    const partA = all.filter((x) => /part a|short conversation/i.test(x.category || ''));
    const academic = all.filter((x) => /academic talk|academic lecture|ibt/i.test(x.category || ''));
    const campus = all.filter((x) => /campus/i.test(x.category || ''));
    const p1 = pickUniqueIds(partA, campus.length ? campus : all, 2, prevIds);
    const p2 = pickUniqueIds(academic, all, C.MISSION_TARGETS.listening - p1.length, p1.concat(prevIds || []));
    const combined = p1.concat(p2);
    if (combined.length < C.MISSION_TARGETS.listening) {
      return combined.concat(pickUniqueIds(all, all, C.MISSION_TARGETS.listening - combined.length, combined));
    }
    return shuffleArray(combined);
  }

  function generateDailySpeakingIds(prevIds) {
    const all = getModuleItems('speaking', true);
    const lpdp = all.filter((x) => /lpdp|wawancara/i.test(x.scenario || ''));
    const ibt = all.filter((x) => /toefl|ibt|summary|akademik|ilmiah|ekonomi|lingkungan|kesimpulan/i.test(x.scenario || '') || x.level === 'TOEFL Prep');
    const p1 = pickUniqueIds(lpdp, ibt, 2, prevIds);
    const p2 = pickUniqueIds(ibt, all, C.MISSION_TARGETS.speaking - p1.length, p1.concat(prevIds || []));
    const combined = p1.concat(p2);
    if (combined.length < C.MISSION_TARGETS.speaking) {
      return combined.concat(pickUniqueIds(all, all, C.MISSION_TARGETS.speaking - combined.length, combined));
    }
    return shuffleArray(combined);
  }

  function generateDailyWritingIds(prevIds) {
    const all = getModuleItems('writing', true);
    const shortDrills = all.filter((x) => /paraphrase|grammar|sentence builder|email/i.test(x.type || ''));
    const shortToefl = shortDrills.filter((x) => x.level === 'TOEFL Prep');
    const essays = all.filter((x) => /integrated|toefl essay|opinion/i.test(x.type || ''));
    const essayInt = essays.filter((x) => /integrated/i.test(x.type || ''));
    const essayToefl = essays.filter((x) => x.level === 'TOEFL Prep');

    const first = pickUniqueIds(shortToefl.length ? shortToefl : shortDrills, all, 1, prevIds);
    const second = pickUniqueIds(essayInt.length ? essayInt : essayToefl, essays.length ? essays : all, 1, first.concat(prevIds || []));
    return first.concat(second);
  }

  function ensureDailyMission(forceRebuild) {
    const today = todayStr();
    const totalLearnDays = (state.baseData.learn && state.baseData.learn.length) || 90;
    const saved = state.dailyMission;

    if (!forceRebuild && saved && saved.date === today && saved.items) {
      // Backfill learnDay validity
      if (!saved.learnDay) saved.learnDay = Math.min(totalLearnDays, state.learnState.currentDay || 1);
      state.learnViewDay = saved.learnDay;
      syncStreakContinuity(state.streakState);
      saveStreakState();
      return saved;
    }

    // Advance curriculum day once per new date if previous day's Learn was completed
    const prevItems = (saved && saved.items) || {};
    if (saved && saved.date && saved.date !== today && state.learnState.lastAdvancedDate !== today) {
      if (saved.progress && saved.progress.learnDone) {
        state.learnState.currentDay = (state.learnState.currentDay || 1) + 1;
      }
      state.learnState.lastAdvancedDate = today;
      saveLearnState();
    }

    const curriculumDay = Math.max(1, Number(state.learnState.currentDay) || 1);
    const isInfinite = curriculumDay > totalLearnDays;
    let learnDay = curriculumDay;
    let learnReason = `Kurikulum Day ${curriculumDay} / ${totalLearnDays}`;

    if (isInfinite) {
      const picked = pickInfiniteLearnDay();
      learnDay = picked.day;
      learnReason = picked.reason;
    }

    const mission = {
      date: today,
      curriculumDay,
      isInfiniteMastery: isInfinite,
      learnDay,
      learnReason,
      items: {
        vocabIds: generateDailyVocabIds(prevItems.vocabIds),
        quizIds: generateDailyQuizIds(prevItems.quizIds),
        listeningIds: generateDailyListeningIds(prevItems.listeningIds),
        speakingIds: generateDailySpeakingIds(prevItems.speakingIds),
        writingIds: generateDailyWritingIds(prevItems.writingIds)
      },
      progress: {
        vocabDoneIds: [],
        quizDoneIds: [],
        learnDone: false,
        listeningDoneIds: [],
        speakingDoneIds: [],
        writingDoneIds: []
      },
      rewards: {
        minimalAwarded: false,
        fullAwarded: false
      }
    };

    state.dailyMission = mission;
    state.learnViewDay = learnDay;
    syncStreakContinuity(state.streakState);
    saveStreakState();
    saveDailyMission();
    return mission;
  }

  function getMissionSummary() {
    const m = state.dailyMission;
    if (!m || !m.progress) {
      return {
        vocab: 0, quiz: 0, learn: 0, listening: 0, speaking: 0, writing: 0,
        vocabDone: false, quizDone: false, learnDone: false, listeningDone: false, speakingDone: false, writingDone: false,
        minimalReady: false, fullReady: false, completedTasks: 0
      };
    }
    const p = m.progress;
    const t = C.MISSION_TARGETS;
    const vocab = (p.vocabDoneIds || []).length;
    const quiz = (p.quizDoneIds || []).length;
    const learn = p.learnDone ? 1 : 0;
    const listening = (p.listeningDoneIds || []).length;
    const speaking = (p.speakingDoneIds || []).length;
    const writing = (p.writingDoneIds || []).length;

    const vocabDone = vocab >= t.vocab;
    const quizDone = quiz >= t.quiz;
    const learnDone = learn >= t.learn;
    const listeningDone = listening >= t.listening;
    const speakingDone = speaking >= t.speaking;
    const writingDone = writing >= t.writing;

    const minimalReady = vocabDone && quizDone && learnDone;
    const fullReady = minimalReady && listeningDone && speakingDone && writingDone;
    const completedTasks = [vocabDone, quizDone, learnDone, listeningDone, speakingDone, writingDone].filter(Boolean).length;

    return {
      vocab, quiz, learn, listening, speaking, writing,
      vocabDone, quizDone, learnDone, listeningDone, speakingDone, writingDone,
      minimalReady, fullReady, completedTasks
    };
  }

  function checkAndAwardStreaks() {
    const m = state.dailyMission;
    if (!m) return;
    const today = todayStr();
    const yesterday = dateOffsetStr(1);
    const sum = getMissionSummary();

    if (!state.streakState.history) state.streakState.history = {};
    const prevHist = state.streakState.history[today] || { minimal: false, full: false, doneCount: 0 };
    prevHist.doneCount = sum.completedTasks;

    // Level 1: Streak Minimal (Api Menyala) = Vocab 10/10 + Quiz 10/10 + Learn 1/1
    if (sum.minimalReady && !m.rewards.minimalAwarded) {
      m.rewards.minimalAwarded = true;
      if (state.streakState.lastMinimalDate === yesterday) {
        state.streakState.minimalStreak = (state.streakState.minimalStreak || 0) + 1;
      } else if (state.streakState.lastMinimalDate !== today) {
        state.streakState.minimalStreak = 1;
      }
      state.streakState.lastMinimalDate = today;
      state.streakState.bestMinimalStreak = Math.max(state.streakState.bestMinimalStreak || 0, state.streakState.minimalStreak);
      prevHist.minimal = true;
      Speech.playChime('success', state.settings.soundEffects);
      addXp(C.XP_RULES.STREAK_MINIMAL_BONUS, '🔥 Streak Minimal (Api Menyala) aktif hari ini!');
      unlockBadge('first-flame');
      if (state.streakState.minimalStreak >= 7) unlockBadge('flame-7');
    }

    // Level 2: Misi Penuh (Api Biru) = All 6 missions done
    if (sum.fullReady && !m.rewards.fullAwarded) {
      m.rewards.fullAwarded = true;
      if (state.streakState.lastFullDate === yesterday) {
        state.streakState.fullStreak = (state.streakState.fullStreak || 0) + 1;
      } else if (state.streakState.lastFullDate !== today) {
        state.streakState.fullStreak = 1;
      }
      state.streakState.lastFullDate = today;
      state.streakState.bestFullStreak = Math.max(state.streakState.bestFullStreak || 0, state.streakState.fullStreak);
      prevHist.full = true;
      Speech.playChime('timer', state.settings.soundEffects);
      addXp(C.XP_RULES.MISSION_FULL_BONUS, '💎 Api Biru! Misi Penuh 6/6 selesai!');
      unlockBadge('blue-flame-1');
      if (state.streakState.fullStreak >= 7) unlockBadge('blue-flame-7');
    }

    state.streakState.history[today] = prevHist;
    saveDailyMission();
    saveStreakState();
    saveProgress();
  }

  function markMissionItemDone(missionKey, itemId) {
    const m = state.dailyMission;
    if (!m || !m.items || !m.progress || !itemId) return false;
    const itemKeyMap = {
      vocab: 'vocabIds',
      quiz: 'quizIds',
      listening: 'listeningIds',
      speaking: 'speakingIds',
      writing: 'writingIds'
    };
    const doneKeyMap = {
      vocab: 'vocabDoneIds',
      quiz: 'quizDoneIds',
      listening: 'listeningDoneIds',
      speaking: 'speakingDoneIds',
      writing: 'writingDoneIds'
    };
    const targetIds = m.items[itemKeyMap[missionKey]] || [];
    const doneIds = m.progress[doneKeyMap[missionKey]] || [];
    if (!targetIds.includes(itemId)) return false;
    if (doneIds.includes(itemId)) return false;

    doneIds.push(itemId);
    m.progress[doneKeyMap[missionKey]] = doneIds;
    saveDailyMission();
    checkAndAwardStreaks();
    return true;
  }

  function markDailyLearnDone(dayNum) {
    const m = state.dailyMission;
    const completedCount = Object.keys(state.learnState.completedDays || {}).length;
    if (dayNum && !state.learnState.completedDays[dayNum]) {
      state.learnState.completedDays[dayNum] = true;
      saveLearnState();
      if (completedCount + 1 >= 30 || dayNum >= 30) unlockBadge('day-30');
      if (dayNum >= 60) unlockBadge('day-60');
      if (dayNum >= 90) unlockBadge('day-90-grad');
    }
    if (m && !m.progress.learnDone) {
      m.progress.learnDone = true;
      if (m.isInfiniteMastery) unlockBadge('infinite-master');
      saveDailyMission();
      Speech.playChime('success', state.settings.soundEffects);
      addXp(C.XP_RULES.LEARN_COMPLETE, `Konsep Day ${dayNum || m.learnDay} selesai dipelajari`);
      checkAndAwardStreaks();
      return true;
    }
    return false;
  }

  function getItemsByIds(moduleId, ids) {
    const pool = getModuleItems(moduleId, true);
    const map = new Map();
    pool.forEach((x) => { if (x && x.id) map.set(x.id, x); });
    return (ids || []).map((id) => map.get(id)).filter(Boolean);
  }

  function startMissionModule(moduleId) {
    if (!state.dailyMission) return;
    if (moduleId === 'learn') {
      state.learnViewDay = state.dailyMission.learnDay || 1;
      navigate('learn');
      return;
    }
    const keyMap = {
      vocabulary: 'vocabIds',
      reading: 'quizIds',
      listening: 'listeningIds',
      speaking: 'speakingIds',
      writing: 'writingIds'
    };
    const ids = state.dailyMission.items[keyMap[moduleId]] || [];
    state.missionMode[moduleId] = true;
    if (moduleId === 'vocabulary') {
      state.vocabSearch = '';
      state.vocabOnlyUnmastered = false;
      state.vocabIndex = 0;
      state.vocabFlipped = false;
      navigate('vocabulary');
      return;
    }
    const missionItems = getItemsByIds(moduleId, ids).map(shuffleItemOptions);
    navigate(moduleId);
    state.sessions[moduleId] = missionItems;
    // Jump directly to first unfinished mission item for smooth UX
    const doneKeyMap = {
      reading: 'quizDoneIds',
      listening: 'listeningDoneIds',
      speaking: 'speakingDoneIds',
      writing: 'writingDoneIds'
    };
    const doneSet = new Set(state.dailyMission.progress[doneKeyMap[moduleId]] || []);
    const firstUndone = missionItems.findIndex((x) => !doneSet.has(x.id));
    if (moduleId === 'reading') { state.readingIndex = firstUndone >= 0 ? firstUndone : 0; state.readingSelected = null; }
    if (moduleId === 'listening') { state.listeningIndex = firstUndone >= 0 ? firstUndone : 0; state.listeningSelected = null; state.listeningShowTranscript = false; }
    if (moduleId === 'speaking') { state.speakingIndex = firstUndone >= 0 ? firstUndone : 0; state.speakingResult = null; state.speakingTranscript = ''; }
    if (moduleId === 'writing') { state.writingIndex = firstUndone >= 0 ? firstUndone : 0; state.writingFeedback = null; state.writingShowSample = false; }
    renderView();
  }

  function exitMissionMode(moduleId) {
    state.missionMode[moduleId] = false;
    if (moduleId === 'vocabulary') {
      state.vocabIndex = 0;
      state.vocabFlipped = false;
    } else if (PRACTICE_MODULES.includes(moduleId)) {
      startPracticeSession(moduleId);
    }
    renderView();
  }

  function timeUntilMidnightLabel() {
    const now = new Date();
    const next = new Date(now);
    next.setHours(24, 0, 0, 0);
    const mins = Math.max(0, Math.floor((next - now) / 60000));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}j ${m}m`;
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
    const learnList = Array.isArray(loaded.learn) ? loaded.learn : [];

    state.baseData = {
      learn: learnList,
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

    // Load & merge Longman 2001 skill datasets (Structure 60, Listening 27 + sampleQuiz, Writing 8)
    state.skillsStructure = loaded.skillsStructure || null;
    state.skillsWriting = loaded.skillsWriting || null;
    const rawListeningSkills = loaded.skillsListening || null;
    const rawSampleQuizMap = loaded.listeningSampleQuiz || {};
    if (window.InitialData && typeof window.InitialData.mergeListeningSampleQuiz === 'function') {
      state.skillsListening = window.InitialData.mergeListeningSampleQuiz(rawListeningSkills, rawSampleQuizMap);
    } else {
      state.skillsListening = rawListeningSkills;
    }
    if (window.InitialData) {
      window.InitialData.skillsStructure = state.skillsStructure;
      window.InitialData.skillsListening = state.skillsListening;
      window.InitialData.listeningSampleQuiz = rawSampleQuizMap;
      window.InitialData.skillsWriting = state.skillsWriting;
    }

    state.dataLoading = false;

    ensureDailyMission(false);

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
      all.push(moduleId === 'vocabulary' ? mergeVocabEnrichment(item) : item);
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
    if (state.readingSubFilter === 'written_expression') {
      return all.filter((item) => item.type === 'Written Expression');
    }
    return all.filter((item) => (item.sourceFile === 'structure' && item.type !== 'Written Expression') || (item.type !== 'Reading Comprehension' && item.type !== 'Written Expression' && item.sourceFile !== 'reading'));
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

  // Format ETS Written Expression markers [A] ... into underlined spans matching item.options when possible
  function formatQuestionHtml(text, item) {
    const raw = String(text || '');
    const isWE = (item && item.type === 'Written Expression') || /\[A\]/.test(raw);
    if (!isWE) return makeWordsClickable(raw);

    if (item && Array.isArray(item.options) && item.options.length === 4) {
      const markers = [];
      item.options.forEach((opt) => {
        const m = String(opt).match(/^\[(A|B|C|D)\]\s*(.+)$/i);
        if (m) markers.push({ letter: m[1].toUpperCase(), phrase: m[2].trim() });
      });
      if (markers.length === 4) {
        let out = makeWordsClickable(raw);
        let replacedAll = true;
        // Replace on raw via unique tokens first so word-tap spans stay intact inside!
        let tokenized = raw;
        markers.forEach((mk, i) => {
          const esc = mk.phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const re = new RegExp(`\\[${mk.letter}\\]\\s*${esc}`, 'i');
          if (re.test(tokenized)) {
            tokenized = tokenized.replace(re, `\uE000${i}\uE001${mk.phrase}\uE002${i}\uE003`);
          } else {
            replacedAll = false;
          }
        });
        if (replacedAll) {
          out = makeWordsClickable(tokenized);
          markers.forEach((mk, i) => {
            out = out
              .replace(`\uE000${i}\uE001`, `<span class="we-mark"><span class="we-letter">${mk.letter}</span><span class="we-phrase">`)
              .replace(`\uE002${i}\uE003`, `</span></span>`);
          });
          return out;
        }
      }
    }

    return makeWordsClickable(raw).replace(/\[(A|B|C|D)\]/g, '<span class="we-letter-inline">$1</span>');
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

    const allSkills = getAllStructureSkills();
    const skillStats = getSkillMasteryStats();
    const totalLisSkills = getAllListeningSkills().length || 27;
    const totalWrtSkills = getAllWritingSkills().length || 8;

    setText('nav-count-mastered', `${skillStats.mastered}/${skillStats.total || 60}`);
    setText('nav-count-learn', allSkills.length || 60);
    setText('nav-count-vocab', getModuleItems('vocabulary', true).length);
    setText('nav-count-reading', getModuleItems('reading', true).length);
    setText('nav-count-listening', totalLisSkills);
    setText('nav-count-speaking', getModuleItems('speaking', true).length);
    setText('nav-count-writing', totalWrtSkills);

    const dot = document.getElementById('api-status-dot');
    if (dot) {
      const hasKey = Boolean(state.settings.apiKey && state.settings.apiKey.trim());
      dot.classList.toggle('online', hasKey);
      dot.title = hasKey ? 'Gemini API Key tersambung' : 'Mode Offline (API Key belum diisi)';
    }
  }

  // ---------- View Navigation ----------
  const VIEW_HEADERS = {
    dashboard: ['Peta Alur Belajar', 'Penguasaan 60 Skill Structure & Written Expression (Longman 2001)'],
    learn: ['Learn Berbasis Skill', 'Materi, rumus, jebakan, bedah kasus & kuis 10 soal per skill'],
    vocabulary: ['Kosakata & Flashcards', 'Prioritas TOEFL Prep / NAWL dengan audio & contoh kalimat'],
    reading: ['Reading, Structure & Written Expression', 'Klik kata sulit untuk kamus popup • Standar ETS'],
    listening: ['Listening Comprehension', 'Part A (1–17) • Part B (18–22) • Part C (23–27) — Audio Multi-Speaker'],
    speaking: ['Speaking Studio (Bonus Modul iBT)', 'Modul bonus iBT dengan timer persiapan/bicara & Speech API'],
    writing: ['Writing (Skills 1–8)', 'Before, While & After Writing + Evaluasi AI Checklist Skills 7 & 8']
  };

  function navigate(view, priorityIds) {
    if (!VIEW_HEADERS[view]) view = 'dashboard';
    Speech.stopSpeaking();
    Speech.stopListening();
    stopReadingTimer();
    if (typeof stopSpeakingBonusTimer === 'function') stopSpeakingBonusTimer();
    state.listeningPlaying = false;
    state.listeningSkillPlayingTurn = -1;
    state.speakingRecording = false;
    state.view = view;

    if (!state.dataLoading && PRACTICE_MODULES.includes(view) && !state.missionMode[view]) {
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
      case 'learn': root.innerHTML = renderLearn(); break;
      case 'vocabulary': root.innerHTML = renderVocabulary(); break;
      case 'reading': root.innerHTML = renderReading(); break;
      case 'listening': root.innerHTML = renderListening(); break;
      case 'speaking': root.innerHTML = renderSpeaking(); break;
      case 'writing': root.innerHTML = renderWriting(); break;
      default: root.innerHTML = renderDashboard();
    }
    bindViewEvents();
  }

  function renderMissionBanner(moduleId) {
    if (!state.missionMode[moduleId] || !state.dailyMission) return '';
    const mapKey = {
      vocabulary: { label: 'Vocab (TOEFL Prep / NAWL)', done: (state.dailyMission.progress.vocabDoneIds || []).length, target: C.MISSION_TARGETS.vocab },
      reading: { label: 'Quiz (Reading + Structure + WE)', done: (state.dailyMission.progress.quizDoneIds || []).length, target: C.MISSION_TARGETS.quiz },
      listening: { label: 'Listening (Part A + Academic Talk)', done: (state.dailyMission.progress.listeningDoneIds || []).length, target: C.MISSION_TARGETS.listening },
      speaking: { label: 'Speaking (iBT + LPDP)', done: (state.dailyMission.progress.speakingDoneIds || []).length, target: C.MISSION_TARGETS.speaking },
      writing: { label: 'Writing (Parafrase + Esai/Integrated)', done: (state.dailyMission.progress.writingDoneIds || []).length, target: C.MISSION_TARGETS.writing }
    };
    const info = mapKey[moduleId];
    if (!info) return '';
    const pct = Math.min(100, Math.round((info.done / info.target) * 100));
    const complete = info.done >= info.target;
    return `
      <div class="mission-banner ${complete ? 'done' : ''}">
        <div class="mission-banner-left">
          <div class="mission-banner-title">
            <span class="badge ${complete ? 'badge-success' : 'badge-primary'}">${complete ? '✓ Misi Selesai' : 'Mode Misi Harian'}</span>
            <strong>${escapeHtml(info.label)}: ${info.done}/${info.target}</strong>
          </div>
          <div class="progress-track" style="margin-top:8px;max-width:340px;">
            <div class="progress-fill" style="width:${pct}%;${complete ? 'background:var(--success);' : ''}"></div>
          </div>
        </div>
        <div class="inline-actions wrap">
          <button class="btn btn-secondary btn-sm" type="button" data-goto="dashboard">&larr; Misi Hari Ini</button>
          <button class="btn btn-ghost btn-sm" type="button" data-exit-mission="${escapeHtml(moduleId)}">Mode Bebas</button>
        </div>
      </div>
    `;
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

  // ---------- SKILL DATA HELPERS (Longman Complete Course 2001) ----------
  function getSkillProgressMap() {
    if (window.SkillQuiz && typeof window.SkillQuiz.getAllSkillProgress === 'function') {
      return window.SkillQuiz.getAllSkillProgress();
    }
    return C.safeStorageGet('toefl_progress', {}) || {};
  }

  function getAllStructureSkills() {
    const chapters = (state.skillsStructure && state.skillsStructure.chapters) || [];
    const list = [];
    chapters.forEach((ch) => {
      (ch.skills || []).forEach((sk) => {
        list.push({ skill: sk, chapter: ch });
      });
    });
    return list;
  }

  function findStructureSkill(skillId) {
    const all = getAllStructureSkills();
    return all.find((x) => x.skill.id === skillId) || all[0] || null;
  }

  function getSkillMasteryStats() {
    const all = getAllStructureSkills();
    const prog = getSkillProgressMap();
    let mastered = 0;
    let learning = 0;
    all.forEach(({ skill }) => {
      const p = prog[skill.id];
      if (!p) return;
      if (p.status === 'mastered') mastered++;
      else if (p.status === 'learning') learning++;
    });
    const total = all.length;
    const untouched = Math.max(0, total - mastered - learning);
    return {
      total,
      mastered,
      learning,
      untouched,
      percent: total > 0 ? Math.round((mastered / total) * 100) : 0
    };
  }

  function getAllListeningSkills() {
    const chapters = (state.skillsListening && state.skillsListening.chapters) || [];
    const list = [];
    chapters.forEach((ch) => {
      (ch.skills || []).forEach((sk) => {
        list.push({ skill: sk, chapter: ch });
      });
    });
    return list;
  }

  function findListeningSkill(skillId) {
    const all = getAllListeningSkills();
    return all.find((x) => x.skill.id === skillId) || all[0] || null;
  }

  function getAllWritingSkills() {
    const chapters = (state.skillsWriting && state.skillsWriting.chapters) || [];
    const list = [];
    chapters.forEach((ch) => {
      (ch.skills || []).forEach((sk) => {
        list.push({ skill: sk, chapter: ch });
      });
    });
    return list;
  }

  function formatSkillQuizSentenceHtml(sentence, part) {
    const raw = String(sentence || '');
    if (String(part).toUpperCase() === 'B') {
      const parts = [];
      const re = /\[([A-D])\]\s*([^\[,.;:]+?)(?=\s*(?:[,.;:]|\band\b|\bor\b|\bbut\b|\[[A-D]\]|$))/gi;
      let lastIndex = 0;
      let match;
      while ((match = re.exec(raw)) !== null) {
        if (match.index > lastIndex) {
          parts.push(escapeHtml(raw.slice(lastIndex, match.index)));
        }
        parts.push(`<span class="inline-flex items-baseline gap-1 px-1.5 py-0.5 mx-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 border-b-2 border-indigo-500 font-semibold text-indigo-800 dark:text-indigo-200"><span class="text-xs font-extrabold text-indigo-600 dark:text-indigo-300">[${escapeHtml(match[1].toUpperCase())}]</span> ${escapeHtml(match[2].trim())}</span>`);
        lastIndex = re.lastIndex;
      }
      if (lastIndex < raw.length) {
        parts.push(escapeHtml(raw.slice(lastIndex)));
      }
      return parts.join('');
    }
    return escapeHtml(raw).replace(
      /_{2,}/g,
      '<span class="inline-block min-w-[78px] mx-1 border-b-2 border-indigo-600 dark:border-indigo-400 text-center font-bold text-indigo-600 dark:text-indigo-300 align-baseline">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>'
    );
  }

  // ---------- 1. DASHBOARD: LEARNING PATH MAP (Menggantikan Streak) ----------
  function renderDashboard() {
    const chapters = (state.skillsStructure && state.skillsStructure.chapters) || [];
    const prog = getSkillProgressMap();
    const stats = getSkillMasteryStats();
    const partA = chapters.filter((c) => c.part === 'A');
    const partB = chapters.filter((c) => c.part === 'B');
    const vocabAll = getModuleItems('vocabulary', true);
    const vocabMastered = vocabAll.filter((v) => state.vocabState[v.id]).length;
    const hasKey = Boolean(C.getApiKey && C.getApiKey());
    const activeFilter = state.pathPartFilter || 'all';

    const renderChapterGroup = (ch) => {
      const chSkills = ch.skills || [];
      const chMastered = chSkills.filter((sk) => prog[sk.id] && prog[sk.id].status === 'mastered').length;
      const isPartB = ch.part === 'B';
      return `
        <div class="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 shadow-sm mb-4">
          <div class="flex flex-wrap items-start justify-between gap-2 mb-3">
            <div>
              <div class="flex items-center gap-2 flex-wrap mb-1">
                <span class="badge ${isPartB ? 'badge-toefl' : 'badge-primary'}">Part ${escapeHtml(ch.part)} • ${isPartB ? 'Error Recognition' : 'Sentence Completion'}</span>
                <span class="text-xs font-bold text-[var(--text-muted)]">${chMastered}/${chSkills.length} Dikuasai</span>
              </div>
              <h4 class="text-base font-bold m-0 text-[var(--text)]">${escapeHtml(ch.title)}</h4>
              <p class="text-xs text-[var(--text-muted)] m-0 mt-0.5">${escapeHtml(ch.subtitle || '')}</p>
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
            ${chSkills.map((sk) => {
              const p = prog[sk.id];
              const status = p ? p.status : 'new';
              const isMastered = status === 'mastered';
              const isLearning = status === 'learning';
              const best = p && Number.isFinite(p.bestScore) ? p.bestScore : 0;
              const totalQ = (sk.quizConfig && sk.quizConfig.questionCount) || 10;

              const nodeClasses = isMastered
                ? 'border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100 dark:border-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                : isLearning
                  ? 'border-blue-500 bg-blue-50 text-blue-950 dark:bg-blue-950/40 dark:text-blue-100 dark:border-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/50'
                  : 'border-slate-300 bg-slate-50 text-slate-800 dark:bg-slate-800/50 dark:text-slate-200 dark:border-slate-600 hover:border-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800';

              const dotClass = isMastered
                ? 'bg-emerald-500 text-white'
                : isLearning
                  ? 'bg-blue-500 text-white'
                  : 'bg-slate-400 text-white';

              const statusLabel = isMastered
                ? `${best}/${totalQ}`
                : isLearning
                  ? 'Belajar'
                  : 'Baru';

              return `
                <button type="button" data-open-skill="${escapeHtml(sk.id)}"
                  class="text-left rounded-xl border-2 p-3 transition-all cursor-pointer flex flex-col justify-between gap-2 min-h-[104px] ${nodeClasses}"
                  title="Skill ${sk.number}: ${escapeHtml(sk.title)}">
                  <div class="flex items-center justify-between gap-1.5 w-full">
                    <span class="inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-extrabold ${dotClass}">${sk.number}</span>
                    <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${isMastered ? 'bg-emerald-600 text-white' : isLearning ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'}">${escapeHtml(statusLabel)}</span>
                  </div>
                  <div class="text-xs font-semibold leading-snug line-clamp-2">${escapeHtml(sk.title)}</div>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      `;
    };

    const nextSkillObj = (() => {
      const all = getAllStructureSkills();
      return all.find(({ skill }) => !prog[skill.id] || prog[skill.id].status !== 'mastered') || all[0] || null;
    })();

    return `
      ${state.dataError ? `<div class="alert-box alert-warning" style="margin-bottom:16px;">${escapeHtml(state.dataError)}</div>` : ''}

      <section class="hero-banner" style="grid-template-columns:1fr;margin-bottom:20px;">
        <div class="hero-content">
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;">
            <span class="hero-eyebrow" style="margin-bottom:0;">Longman Complete Course (2001)</span>
            <span class="hero-eyebrow" style="margin-bottom:0;">${hasKey ? 'Gemini AI Terhubung' : 'Mode Offline (Isi API Key untuk Kuis AI)'}</span>
          </div>
          <h2 class="hero-title">Peta Alur Belajar — ${stats.mastered} / ${stats.total || 60} Skills Mastered</h2>
          <p class="hero-desc">
            Klik setiap node skill untuk membuka kartu materi berbahasa Indonesia (Rumus, Jebakan, Bedah Kasus) lalu luluskan kuis 10 soal (skor minimal <strong>7/10</strong>) agar node berubah hijau.
          </p>

          <div class="hero-progress-wrap" style="margin-top:14px;">
            <div class="hero-progress-meta">
              <span>Progres Penguasaan Keseluruhan: <strong>${stats.mastered} / ${stats.total || 60} Skills Mastered</strong></span>
              <span>${stats.percent}%</span>
            </div>
            <div class="hero-progress-track" style="height:12px;">
              <div class="hero-progress-fill" style="width:${stats.percent}%;background:#34d399;"></div>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-3 mt-4 text-xs font-semibold">
            <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15"><span class="w-2.5 h-2.5 rounded-full bg-slate-300 inline-block"></span> Belum Dipelajari (${stats.untouched})</span>
            <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15"><span class="w-2.5 h-2.5 rounded-full bg-blue-400 inline-block"></span> Sedang Dipelajari (${stats.learning})</span>
            <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15"><span class="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block"></span> Dikuasai ≥ 7/10 (${stats.mastered})</span>
          </div>

          <div class="hero-actions" style="margin-top:16px;">
            ${nextSkillObj ? `<button class="btn btn-hero-white" type="button" data-open-skill="${escapeHtml(nextSkillObj.skill.id)}">Lanjutkan Skill ${nextSkillObj.skill.number}: ${escapeHtml(nextSkillObj.skill.title.slice(0, 28))}${nextSkillObj.skill.title.length > 28 ? '…' : ''} →</button>` : ''}
            <button class="btn btn-hero-glass" type="button" data-goto="vocabulary">Buka Vocab NGSL (${vocabMastered}/${vocabAll.length})</button>
            <button class="btn btn-hero-glass" type="button" id="dash-open-settings">Pengaturan API Key</button>
          </div>
        </div>
      </section>

      <section class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <button type="button" data-goto="listening" class="text-left card p-4 hover:border-indigo-400 transition cursor-pointer">
          <div class="text-xs font-bold text-indigo-600 dark:text-indigo-400 mb-1">LISTENING (OFFLINE + AI)</div>
          <div class="text-lg font-extrabold text-[var(--text)]">${getAllListeningSkills().length || 27} Skills</div>
          <div class="text-xs text-[var(--text-muted)]">Part A, B &amp; C dengan audio multi-speaker</div>
        </button>
        <button type="button" data-goto="writing" class="text-left card p-4 hover:border-indigo-400 transition cursor-pointer">
          <div class="text-xs font-bold text-teal-600 dark:text-teal-400 mb-1">WRITING (SKILLS 1–8)</div>
          <div class="text-lg font-extrabold text-[var(--text)]">3 Tahapan</div>
          <div class="text-xs text-[var(--text-muted)]">Before, While, After + Evaluasi AI 7 &amp; 8</div>
        </button>
        <button type="button" data-goto="vocabulary" class="text-left card p-4 hover:border-indigo-400 transition cursor-pointer">
          <div class="text-xs font-bold text-amber-600 dark:text-amber-400 mb-1">KOSAKATA NGSL</div>
          <div class="text-lg font-extrabold text-[var(--text)]">${vocabMastered}/${vocabAll.length} Hafal</div>
          <div class="text-xs text-[var(--text-muted)]">Flashcards bawaan (tidak berubah)</div>
        </button>
        <button type="button" data-goto="speaking" class="text-left card p-4 hover:border-indigo-400 transition cursor-pointer">
          <div class="text-xs font-bold text-rose-600 dark:text-rose-400 mb-1">BONUS MODUL iBT</div>
          <div class="text-lg font-extrabold text-[var(--text)]">Speaking</div>
          <div class="text-xs text-[var(--text-muted)]">Timer persiapan/bicara &amp; Speech API</div>
        </button>
      </section>

      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div class="flex flex-wrap gap-2">
          <button type="button" class="pill-choice ${activeFilter === 'all' ? 'active' : ''}" data-path-filter="all">Semua (60 Skills)</button>
          <button type="button" class="pill-choice ${activeFilter === 'A' ? 'active' : ''}" data-path-filter="A">Part A: Skills 1–19</button>
          <button type="button" class="pill-choice ${activeFilter === 'B' ? 'active' : ''}" data-path-filter="B">Part B: Skills 20–60</button>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-dash-jump-settings">Atur API Key Gemini</button>
      </div>

      ${chapters.length === 0 ? `
        <div class="empty-state">
          <h3>Data skills_structure.json belum dimuat</h3>
          <p class="muted-text">Pastikan aplikasi dijalankan lewat server lokal (mis. <code>http://localhost/english/</code>) agar file JSON dapat dibaca.</p>
        </div>
      ` : `
        ${(activeFilter === 'all' || activeFilter === 'A') ? `
          <section class="mb-6">
            <h3 class="text-lg font-extrabold m-0 mb-2 text-[var(--text)]">Part A — Structure / Sentence Completion (Skills 1–19)</h3>
            ${partA.map(renderChapterGroup).join('')}
          </section>
        ` : ''}
        ${(activeFilter === 'all' || activeFilter === 'B') ? `
          <section class="mb-6">
            <h3 class="text-lg font-extrabold m-0 mb-2 text-[var(--text)]">Part B — Written Expression / Error Recognition (Skills 20–60)</h3>
            ${partB.map(renderChapterGroup).join('')}
          </section>
        ` : ''}
      `}
    `;
  }

  // ---------- 1B. LEARN BERBASIS SKILL (SKILL CARD + KUIS 10 SOAL AI) ----------
  function renderLearn() {
    const all = getAllStructureSkills();
    if (!all.length) {
      return `<div class="empty-state"><h3>Data skills_structure.json belum tersedia</h3><p class="muted-text">Pastikan aplikasi dijalankan melalui server lokal agar <code>./data/skills_structure.json</code> dapat dimuat.</p></div>`;
    }

    const foundIdx = Math.max(0, all.findIndex((x) => x.skill.id === state.activeSkillId));
    const current = all[foundIdx];
    const { skill, chapter } = current;
    const progMap = getSkillProgressMap();
    const skProg = progMap[skill.id] || null;
    const status = skProg ? skProg.status : 'new';
    const totalQ = (skill.quizConfig && skill.quizConfig.questionCount) || 10;
    const passing = (skill.quizConfig && skill.quizConfig.passingScore) || 7;
    const isPartB = chapter.part === 'B';
    const hasKey = Boolean(C.getApiKey && C.getApiKey());

    const cachedQuiz = state.activeSkillQuiz || (window.SkillQuiz ? window.SkillQuiz.getCachedSkillQuiz(skill.id) : null);
    const quizList = Array.isArray(cachedQuiz) ? cachedQuiz : [];
    const answers = state.activeSkillQuizAnswers || {};
    const answeredCount = Object.keys(answers).length;
    const correctCount = quizList.reduce((acc, q, idx) => acc + (answers[idx] === q.correctIndex ? 1 : 0), 0);

    const statusBadgeHtml = status === 'mastered'
      ? `<span class="badge badge-success">✓ Dikuasai (${skProg.bestScore}/${totalQ})</span>`
      : status === 'learning'
        ? `<span class="badge badge-primary">Sedang Dipelajari${skProg && skProg.bestScore ? ` (Terbaik: ${skProg.bestScore}/${totalQ})` : ''}</span>`
        : `<span class="badge badge-neutral">Belum Dipelajari</span>`;

    return `
      <div class="module-toolbar">
        <div class="inline-actions wrap">
          <button class="btn btn-secondary btn-sm" type="button" id="skill-prev" ${foundIdx <= 0 ? 'disabled' : ''}>&larr; Skill Sebelumnya</button>
          <select class="day-select" id="skill-select" aria-label="Pilih Skill">
            ${all.map(({ skill: s, chapter: c }) => {
              const p = progMap[s.id];
              const mark = p && p.status === 'mastered' ? ` ✓ (${p.bestScore}/${(s.quizConfig && s.quizConfig.questionCount) || 10})` : p && p.status === 'learning' ? ' •' : '';
              return `<option value="${escapeHtml(s.id)}" ${s.id === skill.id ? 'selected' : ''}>Part ${escapeHtml(c.part)} • Skill ${s.number}: ${escapeHtml(s.title)}${mark}</option>`;
            }).join('')}
          </select>
          <button class="btn btn-secondary btn-sm" type="button" id="skill-next" ${foundIdx >= all.length - 1 ? 'disabled' : ''}>Skill Berikutnya &rarr;</button>
        </div>
        <div class="toolbar-right">
          <button class="btn btn-secondary btn-sm" type="button" data-goto="dashboard">&larr; Peta Alur Belajar</button>
        </div>
      </div>

      <article class="card practice-card space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="badge ${isPartB ? 'badge-toefl' : 'badge-primary'}">Part ${escapeHtml(chapter.part)} • ${isPartB ? 'Error Recognition' : 'Sentence Completion'}</span>
            <span class="badge badge-neutral">${escapeHtml(chapter.title)}</span>
            ${statusBadgeHtml}
          </div>
          <span class="text-xs font-bold text-[var(--text-muted)]">Skill ${skill.number} / ${all.length}</span>
        </div>

        <div>
          <h2 class="text-2xl font-extrabold m-0 text-[var(--text)]">Skill ${skill.number}: ${escapeHtml(skill.title)}</h2>
          ${skill.tagline ? `<p class="text-sm font-semibold text-indigo-600 dark:text-indigo-400 m-0 mt-1.5">💡 ${escapeHtml(skill.tagline)}</p>` : ''}
        </div>

        <div class="rounded-xl bg-[var(--surface-soft)] border border-[var(--border)] p-4">
          <div class="text-xs font-extrabold uppercase tracking-wider text-[var(--text-muted)] mb-1">Ringkasan Konsep</div>
          <p class="m-0 text-[var(--text)] leading-relaxed">${makeWordsClickable(skill.summary || '')}</p>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/30 p-4">
            <h3 class="text-sm font-extrabold text-indigo-800 dark:text-indigo-200 m-0 mb-2">📐 Rumus &amp; Pola Cepat</h3>
            <ul class="m-0 pl-5 space-y-1.5 text-sm text-[var(--text)]">
              ${(skill.formulas || []).map((f) => `<li>${escapeHtml(f)}</li>`).join('')}
            </ul>
          </div>

          <div class="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-4">
            <h3 class="text-sm font-extrabold text-amber-800 dark:text-amber-200 m-0 mb-2">⚠️ Jebakan Umum ETS</h3>
            <ul class="m-0 pl-5 space-y-1.5 text-sm text-[var(--text)]">
              ${(skill.traps || []).map((t) => `<li>${escapeHtml(t)}</li>`).join('')}
            </ul>
          </div>
        </div>

        <div>
          <h3 class="text-base font-extrabold m-0 mb-3 text-[var(--text)]">🔍 Bedah Kasus (Correct vs Incorrect)</h3>
          <div class="space-y-3">
            ${(skill.examples || []).map((ex) => {
              const isOk = ex.status === 'correct';
              return `
                <div class="rounded-xl border-2 p-4 ${isOk ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/25' : 'border-rose-300 bg-rose-50/60 dark:border-rose-800 dark:bg-rose-950/25'}">
                  <div class="flex items-center gap-2 mb-1.5">
                    <span class="text-xs font-extrabold uppercase px-2 py-0.5 rounded-full ${isOk ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}">${isOk ? '✓ Correct' : '✕ Incorrect'}</span>
                  </div>
                  <p class="font-serif text-[15px] m-0 text-[var(--text)] ${isOk ? '' : 'line-through decoration-rose-500/70'}">${makeWordsClickable(ex.sentence || '')}</p>
                  ${(!isOk && ex.correction) ? `
                    <p class="font-serif text-[15px] m-0 mt-1.5 font-semibold text-emerald-700 dark:text-emerald-300">→ ${makeWordsClickable(ex.correction)}</p>
                  ` : ''}
                  ${ex.analysis ? `
                    <p class="text-xs sm:text-sm m-0 mt-2 text-[var(--text-secondary)]"><strong>Analisis:</strong> ${escapeHtml(ex.analysis)}</p>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border)]">
          <div class="flex flex-wrap items-center gap-2">
            <button class="btn btn-secondary btn-sm" type="button" id="skill-listen-summary">🔊 Dengarkan Ringkasan</button>
            ${quizList.length > 0 ? `<button class="btn btn-secondary btn-sm" type="button" id="skill-quiz-regenerate" ${state.activeSkillQuizLoading ? 'disabled' : ''}>↻ Generate 10 Soal Baru</button>` : ''}
          </div>
          <button class="btn btn-primary" type="button" id="btn-start-skill-quiz" ${state.activeSkillQuizLoading ? 'disabled' : ''}>
            ${state.activeSkillQuizLoading ? '<span class="btn-spinner"></span><span>Membuat 10 Soal...</span>' : 'Latihan 10 Soal Skill Ini'}
          </button>
        </div>
      </article>

      ${(state.activeSkillQuizShowPanel || state.activeSkillQuizLoading || state.activeSkillQuizError) ? `
        <section id="skill-quiz-panel" class="card practice-card mt-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
            <div>
              <h3 class="text-lg font-extrabold m-0 text-[var(--text)]">Kuis Skill ${skill.number} — Part ${escapeHtml(chapter.part)} (${isPartB ? 'Error Recognition' : 'Sentence Completion'})</h3>
              <p class="text-xs text-[var(--text-muted)] m-0 mt-0.5">Target lulus: minimal <strong>${passing}/${totalQ}</strong> untuk menguasai node (hijau). Soal disimpan otomatis di browser.</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="badge ${answeredCount === quizList.length && quizList.length > 0 ? (correctCount >= passing ? 'badge-success' : 'badge-intermediate') : 'badge-neutral'}">Skor: ${correctCount} / ${quizList.length || totalQ} (${answeredCount} dijawab)</span>
              <button class="btn btn-secondary btn-sm" type="button" id="skill-quiz-regenerate-top" ${state.activeSkillQuizLoading ? 'disabled' : ''}>Generate 10 Soal Baru</button>
            </div>
          </div>

          ${state.activeSkillQuizError ? `
            <div class="alert-box alert-error flex flex-wrap items-center justify-between gap-3">
              <span>${escapeHtml(state.activeSkillQuizError)}</span>
              ${!hasKey ? `<button class="btn btn-secondary btn-sm" type="button" id="skill-quiz-open-settings">Buka Pengaturan API Key</button>` : ''}
            </div>
          ` : ''}

          ${state.activeSkillQuizLoading ? `
            <div class="text-center py-10">
              <div class="btn-spinner" style="width:28px;height:28px;border-width:3px;border-color:rgba(59,91,219,0.2);border-top-color:var(--primary);margin:0 auto 12px;"></div>
              <p class="font-semibold m-0">Menghubungi Gemini 2.5 Flash untuk membuat 10 soal Skill ${skill.number}...</p>
              <p class="text-xs text-[var(--text-muted)] m-0 mt-1">Hasil akan di-cache di localStorage agar tidak perlu generate ulang saat refresh.</p>
            </div>
          ` : quizList.length > 0 ? `
            <div class="space-y-4">
              ${quizList.map((q, qIdx) => {
                const chosen = answers[qIdx];
                const isAnswered = chosen !== undefined;
                const isRight = isAnswered && chosen === q.correctIndex;
                return `
                  <div class="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)]/50 p-4 space-y-3">
                    <div class="flex items-start gap-2.5">
                      <span class="inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-extrabold shrink-0 mt-0.5 ${isAnswered ? (isRight ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white') : 'bg-indigo-600 text-white'}">${qIdx + 1}</span>
                      <p class="m-0 text-[15px] leading-relaxed font-medium text-[var(--text)]">${formatSkillQuizSentenceHtml(q.sentence, chapter.part)}</p>
                    </div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-0 sm:pl-8">
                      ${q.options.map((opt, optIdx) => {
                        let cls = 'border-[var(--border)] bg-[var(--surface)] hover:border-indigo-400';
                        if (isAnswered) {
                          if (optIdx === q.correctIndex) cls = 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100';
                          else if (optIdx === chosen) cls = 'border-rose-500 bg-rose-50 text-rose-900 dark:bg-rose-950/50 dark:text-rose-100';
                          else cls = 'border-[var(--border)] bg-[var(--surface)] opacity-70';
                        }
                        return `
                          <button type="button" data-sq-q="${qIdx}" data-sq-opt="${optIdx}" ${isAnswered ? 'disabled' : ''}
                            class="text-left rounded-lg border-2 px-3 py-2 text-sm flex items-start gap-2 transition cursor-pointer ${cls}">
                            <span class="font-extrabold text-xs px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100 shrink-0">${OPTION_LETTERS[optIdx]}</span>
                            <span>${escapeHtml(opt)}</span>
                          </button>
                        `;
                      }).join('')}
                    </div>
                    ${isAnswered ? `
                      <div class="sm:ml-8 rounded-lg p-3 text-xs sm:text-sm ${isRight ? 'bg-emerald-50 border border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-100' : 'bg-rose-50 border border-rose-200 text-rose-900 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-100'}">
                        <strong>${isRight ? '✓ Benar!' : `✕ Kurang tepat (Jawaban: ${OPTION_LETTERS[q.correctIndex]})`}</strong>
                        ${q.explanation ? `<p class="m-0 mt-1">${escapeHtml(q.explanation)}</p>` : ''}
                      </div>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>

            <div class="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border)]">
              <div class="text-sm font-semibold text-[var(--text)]">
                Dijawab: <strong>${answeredCount}/${quizList.length}</strong> • Benar: <strong>${correctCount}/${quizList.length}</strong>
                ${state.activeSkillQuizSaved ? `<span class="badge badge-success ml-2">Skor Tersimpan!</span>` : ''}
              </div>
              <div class="flex flex-wrap gap-2">
                <button class="btn btn-secondary btn-sm" type="button" id="skill-quiz-reset-answers">Ulangi Kuis Ini</button>
                <button class="btn btn-success" type="button" id="btn-save-skill-score">Selesai &amp; Simpan Skor</button>
              </div>
            </div>
          ` : `
            <p class="muted-text text-sm m-0">Klik <strong>Latihan 10 Soal Skill Ini</strong> untuk membuat kuis otomatis via Gemini 2.5 Flash.</p>
          `}
        </section>
      ` : ''}
    `;
  }

  // ---------- 2. VOCABULARY ----------
  function getFilteredVocab() {
    if (state.missionMode.vocabulary && state.dailyMission) {
      return getItemsByIds('vocabulary', state.dailyMission.items.vocabIds);
    }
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

  async function enrichVocabWithAi(item, isManual) {
    if (!item || !item.word) return;
    const key = item.id || String(item.word).toLowerCase();
    const hasKey = Boolean(state.settings.apiKey && state.settings.apiKey.trim());

    if (!hasKey) {
      if (isManual) openSettingsModal();
      return;
    }
    if (!vocabNeedsAutoFill(item) && !isManual) return;
    if (state.vocabAutoFillLoading[key]) return;
    if (!isManual && state.vocabAutoFillError[key]) return;

    state.vocabAutoFillLoading[key] = true;
    delete state.vocabAutoFillError[key];
    // Preserve 3D flip animation: patch loading text in-place when possible
    if (state.view === 'vocabulary') {
      const exSlot = document.getElementById('fc-example-slot');
      const synSlot = document.getElementById('fc-syn-text');
      const meanSlot = document.getElementById('fc-meaning-text');
      if (exSlot && isBlankText(item.example)) {
        exSlot.innerHTML = `<div class="fc-example-box fc-example-empty"><span class="btn-spinner fc-inline-spinner" aria-hidden="true"></span><span>Membuat contoh kalimat...</span></div>`;
      }
      if (synSlot && cleanSynonymsList(item.synonyms).length === 0) {
        synSlot.textContent = 'Sinonim: memuat...';
      }
      if (meanSlot && isBlankText(item.meaningId)) {
        meanSlot.textContent = 'Mencari arti...';
      }
    }

    try {
      const prompt = C.buildVocabEnrichPrompt(item);
      const raw = await callGemini(prompt, item.level === 'TOEFL Prep');
      const obj = C.extractJsonObject(raw);

      const cur = mergeVocabEnrichment(item);
      const aiSyns = cleanSynonymsList(obj.synonyms);
      const curSyns = cleanSynonymsList(cur.synonyms);
      const aiExample = String(obj.example || '').trim();
      const aiExampleId = String(obj.exampleId || '').trim();

      const enriched = {
        phonetic: isBlankText(cur.phonetic) ? String(obj.phonetic || '').trim() : cur.phonetic,
        pos: isBlankText(cur.pos) ? String(obj.pos || '').trim() : cur.pos,
        meaningId: isBlankText(cur.meaningId) ? String(obj.meaningId || '').trim() : cur.meaningId,
        definitionEn: isBlankText(cur.definitionEn) ? String(obj.definitionEn || '').trim() : cur.definitionEn,
        example: isBlankText(cur.example) ? aiExample : cur.example,
        exampleId: isBlankText(cur.exampleId) ? aiExampleId : cur.exampleId,
        synonyms: curSyns.length > 0 ? curSyns : aiSyns
      };

      // Save to localStorage cache so reopening this card never calls the API again
      state.vocabEnrich[key] = enriched;
      saveVocabEnrich();

      // Also sync in-place if the card lives in customData.vocabulary
      if (Array.isArray(state.customData.vocabulary)) {
        const customIdx = state.customData.vocabulary.findIndex((v) => v && v.id === item.id);
        if (customIdx !== -1) {
          state.customData.vocabulary[customIdx] = Object.assign(
            {},
            state.customData.vocabulary[customIdx],
            enriched
          );
          saveCustomData();
        }
      }

      if (isManual) showToast(`Flashcard "${item.word}" dilengkapi & disimpan!`, 'success');
    } catch (err) {
      state.vocabAutoFillError[key] = err.message || 'Gagal memuat dari AI.';
      if (isManual) showToast(`Auto-Fill gagal: ${state.vocabAutoFillError[key]}`, 'error');
    } finally {
      delete state.vocabAutoFillLoading[key];
      if (state.view === 'vocabulary') renderView();
    }
  }

  function renderVocabExampleBlock(item) {
    const key = item.id || String(item.word || '').toLowerCase();
    const loading = Boolean(state.vocabAutoFillLoading[key]);
    const errMsg = state.vocabAutoFillError[key] || '';
    const hasKey = Boolean(state.settings.apiKey && state.settings.apiKey.trim());
    const hasExample = !isBlankText(item.example);

    if (hasExample) {
      return `
        <div class="fc-example-box">
          <div>&ldquo;${makeWordsClickable(item.example)}&rdquo;</div>
          ${!isBlankText(item.exampleId) ? `<p class="fc-example-id">${escapeHtml(item.exampleId)}</p>` : ''}
        </div>
      `;
    }

    if (loading) {
      return `
        <div class="fc-example-box fc-example-empty">
          <span class="btn-spinner fc-inline-spinner" aria-hidden="true"></span>
          <span>Membuat contoh kalimat...</span>
        </div>
      `;
    }

    if (errMsg) {
      return `
        <div class="fc-example-box fc-example-empty">
          <span>Belum dapat memuat contoh (${escapeHtml(errMsg)}).</span>
          <button class="btn btn-secondary btn-sm fc-autofill-btn" type="button" id="vocab-autofill-btn">Coba Lagi dengan AI</button>
        </div>
      `;
    }

    return `
      <div class="fc-example-box fc-example-empty">
        <span>${hasKey ? 'Contoh kalimat belum tersedia.' : 'Contoh kalimat belum tersedia. Isi API Key untuk melengkapi otomatis.'}</span>
        <button class="btn btn-secondary btn-sm fc-autofill-btn" type="button" id="vocab-autofill-btn">
          ${hasKey ? 'Lengkapi dengan AI' : 'Atur API Key AI'}
        </button>
      </div>
    `;
  }

  function renderVocabulary() {
    const list = getFilteredVocab();
    if (state.vocabIndex >= list.length) state.vocabIndex = 0;
    const item = list[state.vocabIndex];
    const isMastered = item ? Boolean(state.vocabState[item.id]) : false;
    const inMission = state.missionMode.vocabulary && state.dailyMission;
    const missionDoneSet = new Set((state.dailyMission && state.dailyMission.progress && state.dailyMission.progress.vocabDoneIds) || []);
    const isMissionDone = item ? missionDoneSet.has(item.id) : false;
    const itemKey = item ? (item.id || String(item.word || '').toLowerCase()) : '';
    const isEnriching = item ? Boolean(state.vocabAutoFillLoading[itemKey]) : false;
    const cleanSyns = item ? cleanSynonymsList(item.synonyms) : [];
    const needsFill = item ? vocabNeedsAutoFill(item) : false;
    const hasKey = Boolean(state.settings.apiKey && state.settings.apiKey.trim());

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
                    <h3 class="fc-meaning" id="fc-meaning-text">${!isBlankText(item.meaningId) ? escapeHtml(item.meaningId) : (isEnriching ? 'Mencari arti...' : 'Arti belum tersedia')}</h3>
                    ${!isBlankText(item.definitionEn) ? `<p class="fc-def">${escapeHtml(item.definitionEn)}</p>` : ''}
                    <div id="fc-example-slot">${renderVocabExampleBlock(item)}</div>
                  </div>
                  <div class="fc-hint fc-syn-row">
                    <span id="fc-syn-text">Sinonim: ${cleanSyns.length > 0 ? escapeHtml(cleanSyns.join(', ')) : (isEnriching ? 'memuat...' : 'belum tersedia')}</span>
                    ${(!isEnriching && !isBlankText(item.example) && cleanSyns.length === 0 && hasKey)
                      ? ` <button class="btn-link-inline" type="button" id="vocab-autofill-btn">Lengkapi dengan AI</button>`
                      : ''}
                  </div>
                </div>
              </div>
            </div>

            <div class="fc-controls">
              <div class="inline-actions wrap">
                <button class="btn btn-secondary btn-sm" type="button" id="vocab-speak-normal">Dengarkan</button>
                <button class="btn btn-secondary btn-sm" type="button" id="vocab-speak-slow">Pelan 0.7x</button>
                ${(needsFill && !isEnriching) ? `
                  <button class="btn btn-secondary btn-sm" type="button" id="vocab-autofill-toolbar" title="Lengkapi arti, contoh & sinonim via Gemini AI lalu simpan lokal">
                    ${hasKey ? '✨ Lengkapi AI' : '✨ Isi API Key'}
                  </button>
                ` : ''}
                ${inMission ? `
                  <button class="btn ${isMissionDone ? 'btn-success' : 'btn-primary'} btn-sm" type="button" id="vocab-mission-mark">
                    ${isMissionDone ? '✓ Selesai Misi' : 'Tandai Dipelajari (+1)'}
                  </button>
                ` : ''}
                <button class="btn ${isMastered ? 'btn-success' : inMission ? 'btn-secondary' : 'btn-primary'} btn-sm" type="button" id="vocab-toggle-master">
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
                  <div style="min-width:0;">
                    <div class="vocab-row-word">${escapeHtml(v.word)}</div>
                    <div class="vocab-row-mean">${!isBlankText(v.meaningId) ? escapeHtml(v.meaningId) : escapeHtml((v.definitionEn || 'Belum ada arti').slice(0, 48))}</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;">
                    ${(inMission && missionDoneSet.has(v.id)) ? '<span class="badge badge-primary">Misi ✓</span>' : ''}
                    ${state.vocabState[v.id] ? '<span class="badge badge-success">✓</span>' : ''}
                    ${levelBadge(v.level)}
                  </div>
                </button>
              `).join('')}
            </div>
          </div>
        </div>`;

    return `
      ${renderMissionBanner('vocabulary')}
      ${inMission ? '' : `
      <div class="module-toolbar">
        ${renderLevelFilters()}
        <div class="toolbar-right">
          <input type="search" class="search-input" id="vocab-search" placeholder="Cari kata / arti..." value="${escapeHtml(state.vocabSearch)}" />
          ${renderAiButton('vocabulary')}
        </div>
      </div>
      `}
      ${body}
    `;
  }

  // ---------- 3. READING & GRAMMAR QUIZ ----------
  function renderReadingSubFilters() {
    const tabs = [
      { id: 'all', label: 'Semua' },
      { id: 'reading', label: 'Reading' },
      { id: 'structure', label: 'Structure' },
      { id: 'written_expression', label: 'Written Expression' }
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
      ${renderMissionBanner('reading')}
      ${state.missionMode.reading ? '' : `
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
      `}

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

        <p class="question-text">${formatQuestionHtml(item.question, item)}</p>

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
        const list = getSessionItems('reading');
        const curItem = list[state.readingIndex];
        if (curItem) {
          recordQuizOutcome('reading', curItem, false);
          markMissionItemDone('quiz', curItem.id);
        }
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

  // ---------- 4. LISTENING (Longman 2001: Part A, B, C + sampleQuiz + AI) ----------
  function renderListening() {
    const chapters = (state.skillsListening && state.skillsListening.chapters) || [];
    if (!chapters.length) {
      return `<div class="empty-state"><h3>Data skills_listening.json belum tersedia</h3><p class="muted-text">Pastikan aplikasi dijalankan lewat server lokal agar <code>./data/skills_listening.json</code> dan <code>./data/listening_sample_quiz.json</code> dapat dimuat.</p></div>`;
    }

    const activePart = ['A', 'B', 'C'].includes(state.listeningPartTab) ? state.listeningPartTab : 'A';
    const currentChapter = chapters.find((c) => c.part === activePart) || chapters[0];
    const chSkills = currentChapter.skills || [];
    let activeSkill = chSkills.find((s) => s.id === state.listeningSkillId);
    if (!activeSkill) {
      activeSkill = chSkills[0];
      if (activeSkill) state.listeningSkillId = activeSkill.id;
    }

    const aiCached = activeSkill && window.SkillQuiz
      ? window.SkillQuiz.getCachedListeningAiQuizzes(activeSkill.id)
      : [];
    const offlineSamples = (activeSkill && Array.isArray(activeSkill.sampleQuiz)) ? activeSkill.sampleQuiz : [];
    const combinedQuiz = [...offlineSamples, ...aiCached];
    if (state.listeningQuizIdx >= combinedQuiz.length) state.listeningQuizIdx = 0;
    const quizItem = combinedQuiz[state.listeningQuizIdx] || null;
    const hasKey = Boolean(C.getApiKey && C.getApiKey());
    const answered = state.listeningSkillSelected !== null;
    const isCorrect = quizItem && state.listeningSkillSelected === quizItem.correctIndex;
    const showTranscript = state.listeningSkillShowTranscript || !Speech.hasTTS;

    const speakerBadge = (spk) => {
      const s = String(spk || 'narrator').toLowerCase();
      if (s === 'man') return { label: 'Man', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200' };
      if (s === 'woman') return { label: 'Woman', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200' };
      return { label: 'Narrator', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200' };
    };

    return `
      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div class="flex flex-wrap gap-2">
          ${chapters.map((ch) => `
            <button type="button" data-lis-part="${escapeHtml(ch.part)}"
              class="pill-choice ${ch.part === currentChapter.part ? 'active' : ''}">
              Part ${escapeHtml(ch.part)}: ${ch.part === 'A' ? 'Short Dialogues (1–17)' : ch.part === 'B' ? 'Long Conversations (18–22)' : 'Long Talks (23–27)'}
            </button>
          `).join('')}
        </div>
        <button class="btn btn-secondary btn-sm" type="button" data-goto="dashboard">&larr; Peta Belajar</button>
      </div>

      <div class="card p-4 mb-4">
        <div class="mb-3">
          <h2 class="text-lg font-extrabold m-0 text-[var(--text)]">${escapeHtml(currentChapter.title)}</h2>
          <p class="text-xs text-[var(--text-muted)] m-0 mt-0.5">${escapeHtml(currentChapter.subtitle || '')}</p>
        </div>
        <div class="flex flex-wrap gap-2">
          ${chSkills.map((sk) => {
            const isActive = activeSkill && sk.id === activeSkill.id;
            const hasOffline = Array.isArray(sk.sampleQuiz) && sk.sampleQuiz.length > 0;
            return `
              <button type="button" data-lis-skill="${escapeHtml(sk.id)}"
                class="text-xs font-semibold px-3 py-1.5 rounded-lg border transition cursor-pointer ${isActive ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-[var(--surface-soft)] text-[var(--text)] border-[var(--border)] hover:border-indigo-400'}">
                #${sk.number} ${escapeHtml(sk.title.slice(0, 26))}${sk.title.length > 26 ? '…' : ''} ${hasOffline ? '•' : ''}
              </button>
            `;
          }).join('')}
        </div>
      </div>

      ${activeSkill ? `
        <div class="card practice-card space-y-4">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div class="flex flex-wrap items-center gap-2 mb-1">
                <span class="badge badge-primary">Part ${escapeHtml(currentChapter.part)}</span>
                <span class="badge badge-neutral">Skill ${activeSkill.number}</span>
                ${quizItem && quizItem.isAi ? '<span class="badge badge-toefl">Soal AI (Gemini 2.5)</span>' : '<span class="badge badge-success">Latihan Offline</span>'}
              </div>
              <h3 class="text-xl font-extrabold m-0 text-[var(--text)]">Skill ${activeSkill.number}: ${escapeHtml(activeSkill.title)}</h3>
              ${activeSkill.tagline ? `<p class="text-sm font-semibold text-indigo-600 dark:text-indigo-400 m-0 mt-1">💡 ${escapeHtml(activeSkill.tagline)}</p>` : ''}
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="lis-generate-ai-btn" ${state.listeningSkillAiLoading ? 'disabled' : ''}>
              ${state.listeningSkillAiLoading ? '<span class="btn-spinner"></span><span>Membuat Soal...</span>' : '✨ Generate Soal Baru (AI)'}
            </button>
          </div>

          <div class="rounded-xl bg-[var(--surface-soft)] border border-[var(--border)] p-3.5 text-sm space-y-1.5">
            <p class="m-0 text-[var(--text)]">${escapeHtml(activeSkill.summary || '')}</p>
            ${activeSkill.formula ? `<p class="m-0 font-semibold text-indigo-700 dark:text-indigo-300">📐 Rumus: ${escapeHtml(activeSkill.formula)}</p>` : ''}
          </div>

          ${!quizItem ? `
            <div class="empty-state">
              <p class="muted-text">Belum ada soal untuk skill ini. ${hasKey ? 'Klik "Generate Soal Baru (AI)" di atas.' : 'Isi API Key Gemini di Pengaturan untuk membuat soal AI.'}</p>
            </div>
          ` : `
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
              <span>Latihan ${state.listeningQuizIdx + 1} / ${combinedQuiz.length} (${offlineSamples.length} offline${aiCached.length ? ` + ${aiCached.length} AI` : ''})</span>
              ${combinedQuiz.length > 1 ? `
                <div class="flex gap-1.5">
                  <button type="button" class="btn btn-secondary btn-sm" id="lis-quiz-prev">&larr; Soal Sebelumnya</button>
                  <button type="button" class="btn btn-secondary btn-sm" id="lis-quiz-next">Soal Berikutnya &rarr;</button>
                </div>
              ` : ''}
            </div>

            ${!Speech.hasTTS ? `
              <div class="alert-box alert-warning">
                Browser ini tidak mendukung Text-to-Speech otomatis. Transkrip ditampilkan sebagai alternatif agar latihan tetap berjalan lancar.
              </div>
            ` : ''}

            <div class="audio-player-box">
              <div class="audio-row">
                <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
                  <button class="btn btn-primary" type="button" id="listen-play-btn">
                    ${state.listeningPlaying ? '⏹ Hentikan Audio' : '▶ Putar Audio Dialog'}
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
                <span class="muted-text text-xs">Audio dibacakan bergantian sesuai speaker (man, woman, narrator).</span>
              </div>

              ${showTranscript ? `
                <div class="transcript-box space-y-2">
                  ${(quizItem.script || []).map((line, li) => {
                    const sb = speakerBadge(line.speaker);
                    const isSpeakingNow = state.listeningSkillPlayingTurn === li;
                    return `
                      <div class="flex items-start gap-2 rounded-lg p-2 transition ${isSpeakingNow ? 'bg-indigo-100/80 dark:bg-indigo-900/40 ring-2 ring-indigo-500' : ''}">
                        <span class="text-[11px] font-extrabold uppercase px-2 py-0.5 rounded-full shrink-0 mt-0.5 ${sb.cls}">${sb.label}</span>
                        <span class="text-sm text-[var(--text)]">${makeWordsClickable(line.text || '')}</span>
                      </div>
                    `;
                  }).join('')}
                </div>
              ` : ''}
            </div>

            <p class="question-text">${makeWordsClickable(quizItem.question || '')}</p>

            <div class="options-list">
              ${(quizItem.options || []).map((opt, idx) => {
                let cls = '';
                if (answered) {
                  if (idx === quizItem.correctIndex) cls = 'correct';
                  else if (idx === state.listeningSkillSelected) cls = 'wrong';
                }
                return `<button class="option-btn ${cls}" type="button" data-lis-opt="${idx}" ${answered ? 'disabled' : ''}>
                  <span class="option-key">${OPTION_LETTERS[idx] || idx + 1}</span>
                  <span>${escapeHtml(opt)}</span>
                </button>`;
              }).join('')}
            </div>

            ${answered ? `
              <div class="feedback-box ${isCorrect ? 'ok' : 'err'}">
                <p class="feedback-title">${isCorrect ? '✓ Mantap, pendengaranmu tajam!' : '✕ Jawaban tepat: ' + escapeHtml(OPTION_LETTERS[quizItem.correctIndex])}</p>
                <p class="feedback-text">${escapeHtml(quizItem.explanation || '')}</p>
              </div>
            ` : ''}
          `}
        </div>
      ` : ''}
    `;
  }

  // ---------- 5. SPEAKING (Bonus Modul iBT) ----------
  function renderSpeaking() {
    const list = getSessionItems('speaking');
    if (state.speakingIndex >= list.length) state.speakingIndex = 0;
    const item = list[state.speakingIndex];

    const phaseLabel = state.speakingTimerPhase === 'prep'
      ? '⏳ Persiapan'
      : state.speakingTimerPhase === 'speak'
        ? '🎙️ Waktu Bicara!'
        : 'Siap Dimulai';

    const ibtBanner = `
      <div class="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/35 p-4 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2 mb-1">
            <span class="badge badge-toefl">Bonus Modul iBT</span>
            <span class="text-xs font-bold text-[var(--text-muted)]">Longman 2001 tidak memuat sesi Speaking</span>
          </div>
          <p class="text-xs sm:text-sm m-0 text-[var(--text-secondary)]">Gunakan timer persiapan &amp; bicara ala TOEFL iBT di samping latihan pengucapan Speech API yang sudah tersedia.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-mono text-lg font-extrabold px-3 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)]" id="spk-timer-display">
            ${phaseLabel}: ${state.speakingTimerPhase === 'idle' ? `${state.speakingTimerPrepSec}d` : `${state.speakingTimerRemaining}d`}
          </span>
          <button class="btn btn-primary btn-sm" type="button" id="spk-timer-start">${state.speakingTimerPhase === 'idle' ? 'Mulai Prep→Bicara' : 'Reset Timer'}</button>
          <select id="spk-timer-preset" class="day-select" style="min-width:auto;padding:6px 8px;font-size:12px;" aria-label="Preset Timer Speaking">
            <option value="15-45" ${state.speakingTimerPrepSec === 15 ? 'selected' : ''}>15d / 45d (Task 1)</option>
            <option value="30-60" ${state.speakingTimerPrepSec === 30 ? 'selected' : ''}>30d / 60d (Task 2–4)</option>
          </select>
        </div>
      </div>
    `;

    if (!item) {
      return `${ibtBanner}<div class="module-toolbar">${renderLevelFilters()}${renderAiButton('speaking')}</div>
        <div class="empty-state"><p class="muted-text">Belum ada frasa speaking pada filter ini.</p></div>`;
    }

    const res = state.speakingResult;

    return `
      ${ibtBanner}
      ${renderMissionBanner('speaking')}
      ${state.missionMode.speaking ? '' : `
      <div class="module-toolbar">
        ${renderLevelFilters()}
        <div class="toolbar-right">
          ${renderAiButton('speaking')}
        </div>
      </div>
      `}

      <div class="card practice-card">
        <div class="practice-meta">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="badge badge-toefl">Bonus Modul iBT</span>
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
          <div class="inline-actions wrap">
            <button class="btn btn-secondary btn-sm" type="button" id="speak-prev">&larr; Sebelumnya</button>
            <button class="btn ${state.dailyMission && (state.dailyMission.progress.speakingDoneIds || []).includes(item.id) ? 'btn-success' : 'btn-secondary'} btn-sm" type="button" id="speak-mark-done">
              ${state.dailyMission && (state.dailyMission.progress.speakingDoneIds || []).includes(item.id) ? '✓ Latihan Selesai' : 'Tandai Latihan Selesai'}
            </button>
          </div>
          <div class="inline-actions">
            <button class="btn btn-secondary btn-sm" type="button" id="speak-shuffle">Acak Ulang Sesi</button>
            <button class="btn btn-primary btn-sm" type="button" id="speak-next">Frasa Berikutnya &rarr;</button>
          </div>
        </div>
      </div>
    `;
  }

  // ---------- 6. WRITING (Longman 2001: Before, While, After + Essay Prompt Bank) ----------
  function renderWriting() {
    const data = state.skillsWriting;
    const chapters = (data && data.chapters) || [];
    const promptBank = (data && data.essayPromptBank) || [];

    if (!chapters.length) {
      return `<div class="empty-state"><h3>Data skills_writing.json belum tersedia</h3><p class="muted-text">Pastikan aplikasi dijalankan lewat server lokal agar <code>./data/skills_writing.json</code> dapat dimuat.</p></div>`;
    }

    const activeStage = chapters.find((c) => c.stage === state.writingStageTab) || chapters[0];
    const selectedPrompt = promptBank.find((p) => p.id === state.writingPromptId) || promptBank[0] || null;
    const draft = selectedPrompt ? (state.writingEssayDrafts[selectedPrompt.id] || '') : '';
    const words = countWords(draft);
    const hasKey = Boolean(C.getApiKey && C.getApiKey());

    return `
      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div class="flex flex-wrap gap-2">
          ${chapters.map((ch) => `
            <button type="button" data-wrt-stage="${escapeHtml(ch.stage)}"
              class="pill-choice ${ch.stage === activeStage.stage ? 'active' : ''}">
              ${escapeHtml(ch.stage)} (${(ch.skills || []).length > 0 ? `Skills ${ch.skills[0].number}–${ch.skills[ch.skills.length - 1].number}` : ''})
            </button>
          `).join('')}
        </div>
        <button class="btn btn-secondary btn-sm" type="button" data-goto="dashboard">&larr; Peta Belajar</button>
      </div>

      <section class="mb-5 space-y-3">
        <div class="mb-2">
          <h2 class="text-lg font-extrabold m-0 text-[var(--text)]">${escapeHtml(activeStage.title)}</h2>
          <p class="text-xs text-[var(--text-muted)] m-0 mt-0.5">${escapeHtml(activeStage.subtitle || '')}</p>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          ${(activeStage.skills || []).map((sk) => `
            <article class="card p-4 space-y-3">
              <div>
                <div class="flex items-center gap-2 mb-1">
                  <span class="badge badge-primary">Skill ${sk.number}</span>
                  <span class="badge badge-neutral">${escapeHtml(activeStage.stage)}</span>
                </div>
                <h3 class="text-base font-extrabold m-0 text-[var(--text)]">${escapeHtml(sk.title)}</h3>
                ${sk.tagline ? `<p class="text-xs font-semibold text-indigo-600 dark:text-indigo-400 m-0 mt-1">💡 ${escapeHtml(sk.tagline)}</p>` : ''}
              </div>
              <p class="text-sm m-0 text-[var(--text)]">${escapeHtml(sk.summary || '')}</p>
              ${(sk.formulas && sk.formulas.length) ? `
                <div class="rounded-lg bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 p-3">
                  <div class="text-[11px] font-extrabold uppercase text-indigo-700 dark:text-indigo-300 mb-1">Rumus / Langkah</div>
                  <ul class="m-0 pl-4 space-y-1 text-xs text-[var(--text)]">
                    ${sk.formulas.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}
                  </ul>
                </div>
              ` : ''}
              ${(sk.traps && sk.traps.length) ? `
                <div class="rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 p-3">
                  <div class="text-[11px] font-extrabold uppercase text-amber-700 dark:text-amber-300 mb-1">Jebakan Umum</div>
                  <ul class="m-0 pl-4 space-y-1 text-xs text-[var(--text)]">
                    ${sk.traps.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}
                  </ul>
                </div>
              ` : ''}
              ${sk.sampleTask ? `
                <div class="rounded-lg bg-[var(--surface-soft)] border border-[var(--border)] p-3 text-xs space-y-1">
                  <div class="font-extrabold text-[var(--text-muted)] uppercase">Contoh Latihan</div>
                  <p class="m-0 font-serif text-[var(--text)]">${escapeHtml(sk.sampleTask.prompt || '')}</p>
                  <p class="m-0 text-emerald-700 dark:text-emerald-300"><strong>Catatan:</strong> ${escapeHtml(sk.sampleTask.analysis || '')}</p>
                </div>
              ` : ''}
            </article>
          `).join('')}
        </div>
      </section>

      <section class="card practice-card space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div>
            <h3 class="text-lg font-extrabold m-0 text-[var(--text)]">✍️ Latihan Esai (Essay Prompt Bank)</h3>
            <p class="text-xs text-[var(--text-muted)] m-0 mt-0.5">Pilih topik lalu evaluasi tulisanmu berdasarkan checklist <strong>Skills 7 &amp; 8</strong> (variasi struktur kalimat, S-V agreement, tenses, &amp; saran perbaikan).</p>
          </div>
          <span class="badge ${hasKey ? 'badge-success' : 'badge-neutral'}">${hasKey ? 'AI Evaluasi Siap' : 'Mode Checklist Lokal'}</span>
        </div>

        <label class="field">
          <span>Pilih Topik Esai</span>
          <select id="wrt-prompt-select" class="day-select" style="width:100%;">
            ${promptBank.map((p, idx) => `
              <option value="${escapeHtml(p.id)}" ${selectedPrompt && p.id === selectedPrompt.id ? 'selected' : ''}>
                #${idx + 1} [${escapeHtml((p.type || 'essay').replace(/_/g, ' ').toUpperCase())}] ${escapeHtml(p.prompt.slice(0, 80))}${p.prompt.length > 80 ? '…' : ''}
              </option>
            `).join('')}
          </select>
        </label>

        ${selectedPrompt ? `
          <div class="rounded-xl bg-[var(--surface-soft)] border border-[var(--border)] p-4">
            <span class="badge badge-primary mb-2 inline-block">${escapeHtml((selectedPrompt.type || 'essay').replace(/_/g, ' '))}</span>
            <p class="m-0 font-serif text-[15px] text-[var(--text)] leading-relaxed">${makeWordsClickable(selectedPrompt.prompt)}</p>
          </div>

          <textarea class="writing-area" id="wrt-essay-textarea" style="min-height:220px;" placeholder="Mulai tulis esai TOEFL kamu di sini (minimal 1 paragraf untuk evaluasi AI yang optimal)...">${escapeHtml(draft)}</textarea>

          <div class="writing-stats">
            <span id="wrt-essay-word-count"><strong>${words}</strong> kata (target esai TOEFL: 250–300 kata)</span>
            <span class="muted-text">Draf otomatis tersimpan di browser</span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button class="btn btn-primary" type="button" id="wrt-eval-ai-btn" ${state.writingEssayLoading ? 'disabled' : ''}>
              ${state.writingEssayLoading ? '<span class="btn-spinner"></span><span>Mengevaluasi...</span>' : (hasKey ? 'Evaluasi AI (Checklist Skills 7 & 8)' : 'Cek Esai (Checklist Lokal)')}
            </button>
            <button class="btn btn-secondary btn-sm" type="button" id="wrt-clear-draft">Bersihkan Draf</button>
          </div>

          ${state.writingEssayFeedback ? `
            <div class="feedback-box ok" style="margin-top:12px;">
              <p class="feedback-title">${escapeHtml(state.writingEssayFeedback.title)}</p>
              <div class="feedback-text" style="white-space:pre-line;line-height:1.65;">${escapeHtml(state.writingEssayFeedback.body)}</div>
            </div>
          ` : ''}
        ` : ''}
      </section>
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

    // Dashboard Learning Path Map bindings
    document.querySelectorAll('[data-open-skill]').forEach((el) => {
      el.addEventListener('click', () => openSkillCard(el.dataset.openSkill));
    });
    document.querySelectorAll('[data-path-filter]').forEach((el) => {
      el.addEventListener('click', () => {
        state.pathPartFilter = el.dataset.pathFilter || 'all';
        renderView();
      });
    });
    const dSet = document.getElementById('dash-open-settings');
    if (dSet) dSet.addEventListener('click', openSettingsModal);
    const dSet2 = document.getElementById('btn-dash-jump-settings');
    if (dSet2) dSet2.addEventListener('click', openSettingsModal);
    const dTim = document.getElementById('dash-open-timer');
    if (dTim) dTim.addEventListener('click', () => openModal('timer-modal'));

    // Learn (Skill Card + 10-question quiz) bindings
    if (state.view === 'learn') {
      const all = getAllStructureSkills();
      const foundIdx = Math.max(0, all.findIndex((x) => x.skill.id === state.activeSkillId));
      const curObj = all[foundIdx];
      const sPrev = document.getElementById('skill-prev');
      if (sPrev) sPrev.addEventListener('click', () => {
        if (foundIdx > 0) openSkillCard(all[foundIdx - 1].skill.id);
      });
      const sNext = document.getElementById('skill-next');
      if (sNext) sNext.addEventListener('click', () => {
        if (foundIdx < all.length - 1) openSkillCard(all[foundIdx + 1].skill.id);
      });
      const sSel = document.getElementById('skill-select');
      if (sSel) sSel.addEventListener('change', (e) => openSkillCard(e.target.value));
      const sListen = document.getElementById('skill-listen-summary');
      if (sListen && curObj) sListen.addEventListener('click', () => {
        speakWithToast(`Skill ${curObj.skill.number}. ${curObj.skill.title}. ${curObj.skill.summary}`, state.settings.speechRate);
      });
      const startQuizBtn = document.getElementById('btn-start-skill-quiz');
      if (startQuizBtn && curObj) startQuizBtn.addEventListener('click', () => runSkillQuizGeneration(curObj.skill, curObj.chapter.part, false));
      const regenBtn1 = document.getElementById('skill-quiz-regenerate');
      if (regenBtn1 && curObj) regenBtn1.addEventListener('click', () => runSkillQuizGeneration(curObj.skill, curObj.chapter.part, true));
      const regenBtn2 = document.getElementById('skill-quiz-regenerate-top');
      if (regenBtn2 && curObj) regenBtn2.addEventListener('click', () => runSkillQuizGeneration(curObj.skill, curObj.chapter.part, true));
      const sqSettings = document.getElementById('skill-quiz-open-settings');
      if (sqSettings) sqSettings.addEventListener('click', openSettingsModal);

      document.querySelectorAll('[data-sq-q]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const qIdx = Number(btn.dataset.sqQ);
          const optIdx = Number(btn.dataset.sqOpt);
          if (state.activeSkillQuizAnswers[qIdx] !== undefined) return;
          const list = state.activeSkillQuiz || (curObj && window.SkillQuiz ? window.SkillQuiz.getCachedSkillQuiz(curObj.skill.id) : null) || [];
          const q = list[qIdx];
          if (!q) return;
          state.activeSkillQuizAnswers[qIdx] = optIdx;
          state.activeSkillQuizSaved = false;
          if (optIdx === q.correctIndex) {
            Speech.playChime('success', state.settings.soundEffects);
            addXp(C.XP_RULES.QUIZ_CORRECT, 'Jawaban kuis skill tepat');
          } else {
            Speech.playChime('error', state.settings.soundEffects);
            addXp(C.XP_RULES.QUIZ_ATTEMPT);
          }
          renderView();
        });
      });

      const resetQuizAns = document.getElementById('skill-quiz-reset-answers');
      if (resetQuizAns) resetQuizAns.addEventListener('click', () => {
        state.activeSkillQuizAnswers = {};
        state.activeSkillQuizSaved = false;
        renderView();
      });

      const saveScoreBtn = document.getElementById('btn-save-skill-score');
      if (saveScoreBtn && curObj) saveScoreBtn.addEventListener('click', () => {
        const list = state.activeSkillQuiz || (window.SkillQuiz ? window.SkillQuiz.getCachedSkillQuiz(curObj.skill.id) : null) || [];
        if (!list.length) return;
        const answers = state.activeSkillQuizAnswers || {};
        const score = list.reduce((acc, q, idx) => acc + (answers[idx] === q.correctIndex ? 1 : 0), 0);
        const total = list.length;
        const passing = (curObj.skill.quizConfig && curObj.skill.quizConfig.passingScore) || 7;
        const saved = window.SkillQuiz
          ? window.SkillQuiz.saveSkillProgress(curObj.skill.id, score, total, passing)
          : null;
        state.activeSkillQuizSaved = true;
        updateSidebarMeta();
        if (saved && saved.status === 'mastered') {
          Speech.playChime('success', state.settings.soundEffects);
          showToast(`🎉 Skill ${curObj.skill.number} DIKUASAI! Skor: ${score}/${total} (Terbaik: ${saved.bestScore}/${total})`, 'success');
        } else {
          showToast(`Skor disimpan: ${score}/${total}. Capai ≥ ${passing}/${total} untuk menguasai skill ini!`, 'info');
        }
        renderView();
      });
    }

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
          // Auto-fill when flipping open if meaning, example, or synonyms are empty/dash
          if (state.vocabFlipped && item && vocabNeedsAutoFill(item)) {
            enrichVocabWithAi(item, false);
          }
        });
      }
      const autoFillBtn = document.getElementById('vocab-autofill-btn');
      if (autoFillBtn && item) {
        autoFillBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          enrichVocabWithAi(item, true);
        });
      }
      const autoFillToolbar = document.getElementById('vocab-autofill-toolbar');
      if (autoFillToolbar && item) {
        autoFillToolbar.addEventListener('click', () => {
          state.vocabFlipped = true;
          enrichVocabWithAi(item, true);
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
      const mMarkBtn = document.getElementById('vocab-mission-mark');
      if (mMarkBtn && item) {
        mMarkBtn.addEventListener('click', () => {
          const newlyDone = markMissionItemDone('vocab', item.id);
          if (newlyDone) {
            Speech.playChime('success', state.settings.soundEffects);
            showToast(`Vocab misi +1: "${item.word}"`, 'success');
            // Auto advance to next card inside mission for crisp flow
            if (state.vocabIndex < list.length - 1) {
              state.vocabIndex++;
              state.vocabFlipped = false;
            }
          }
          renderView();
        });
      }
      const masterBtn = document.getElementById('vocab-toggle-master');
      if (masterBtn && item) {
        masterBtn.addEventListener('click', () => {
          const next = !state.vocabState[item.id];
          if (next) {
            state.vocabState[item.id] = true;
            addXp(C.XP_RULES.VOCAB_MASTER, `Hafal "${item.word}"`);
            markMissionItemDone('vocab', item.id);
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
            recordQuizOutcome('reading', item, true);
            Speech.playChime('success', state.settings.soundEffects);
            addXp(C.XP_RULES.QUIZ_CORRECT, 'Jawaban tepat');
          } else {
            recordQuizOutcome('reading', item, false);
            Speech.playChime('error', state.settings.soundEffects);
            addXp(C.XP_RULES.QUIZ_ATTEMPT);
          }
          markMissionItemDone('quiz', item.id);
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

    // Listening (Longman 2001 Part A/B/C + multi-speaker TTS + AI) bindings
    if (state.view === 'listening') {
      const chapters = (state.skillsListening && state.skillsListening.chapters) || [];
      const curCh = chapters.find((c) => c.part === state.listeningPartTab) || chapters[0];
      const chSkills = (curCh && curCh.skills) || [];
      const activeSkill = chSkills.find((s) => s.id === state.listeningSkillId) || chSkills[0] || null;
      const aiCached = activeSkill && window.SkillQuiz
        ? window.SkillQuiz.getCachedListeningAiQuizzes(activeSkill.id)
        : [];
      const combinedQuiz = [...((activeSkill && activeSkill.sampleQuiz) || []), ...aiCached];
      const quizItem = combinedQuiz[state.listeningQuizIdx] || null;

      document.querySelectorAll('[data-lis-part]').forEach((btn) => {
        btn.addEventListener('click', () => {
          Speech.stopSpeaking();
          state.listeningPlaying = false;
          state.listeningSkillPlayingTurn = -1;
          state.listeningPartTab = btn.dataset.lisPart;
          const nextCh = chapters.find((c) => c.part === state.listeningPartTab);
          state.listeningSkillId = (nextCh && nextCh.skills && nextCh.skills[0] && nextCh.skills[0].id) || '';
          state.listeningQuizIdx = 0;
          state.listeningSkillSelected = null;
          state.listeningSkillShowTranscript = false;
          renderView();
        });
      });

      document.querySelectorAll('[data-lis-skill]').forEach((btn) => {
        btn.addEventListener('click', () => {
          Speech.stopSpeaking();
          state.listeningPlaying = false;
          state.listeningSkillPlayingTurn = -1;
          state.listeningSkillId = btn.dataset.lisSkill;
          state.listeningQuizIdx = 0;
          state.listeningSkillSelected = null;
          state.listeningSkillShowTranscript = false;
          renderView();
        });
      });

      const playBtn = document.getElementById('listen-play-btn');
      if (playBtn && quizItem) {
        playBtn.addEventListener('click', () => {
          if (state.listeningPlaying) {
            Speech.stopSpeaking();
            state.listeningPlaying = false;
            state.listeningSkillPlayingTurn = -1;
            renderView();
            return;
          }
          const ok = Speech.speakDialogue(quizItem.script || [], {
            rate: state.listeningRate,
            voiceName: state.settings.voiceName,
            onStart: () => {
              state.listeningPlaying = true;
              const b = document.getElementById('listen-play-btn');
              const w = document.getElementById('listen-waves');
              if (b) b.textContent = '⏹ Hentikan Audio';
              if (w) w.classList.add('playing');
            },
            onTurn: (turnIdx) => {
              state.listeningSkillPlayingTurn = turnIdx;
              if (state.listeningSkillShowTranscript) renderView();
            },
            onEnd: () => {
              state.listeningPlaying = false;
              state.listeningSkillPlayingTurn = -1;
              const b = document.getElementById('listen-play-btn');
              const w = document.getElementById('listen-waves');
              if (b) b.textContent = '▶ Putar Audio Dialog';
              if (w) w.classList.remove('playing');
              if (state.listeningSkillShowTranscript) renderView();
            },
            onError: (msg) => {
              state.listeningPlaying = false;
              state.listeningSkillPlayingTurn = -1;
              state.listeningSkillShowTranscript = true;
              showToast(msg, 'warning');
              renderView();
            }
          });
          if (!ok) {
            state.listeningSkillShowTranscript = true;
            renderView();
          }
        });
      }

      document.querySelectorAll('[data-listen-rate]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.listeningRate = Number(btn.dataset.listenRate);
          Speech.stopSpeaking();
          state.listeningPlaying = false;
          state.listeningSkillPlayingTurn = -1;
          renderView();
        });
      });

      const trBtn = document.getElementById('listen-toggle-transcript');
      if (trBtn) trBtn.addEventListener('click', () => {
        state.listeningSkillShowTranscript = !state.listeningSkillShowTranscript;
        renderView();
      });

      document.querySelectorAll('[data-lis-opt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (state.listeningSkillSelected !== null || !quizItem) return;
          const chosen = Number(btn.dataset.lisOpt);
          state.listeningSkillSelected = chosen;
          if (chosen === quizItem.correctIndex) {
            Speech.playChime('success', state.settings.soundEffects);
            addXp(C.XP_RULES.LISTENING_CORRECT, 'Listening benar');
          } else {
            Speech.playChime('error', state.settings.soundEffects);
            addXp(C.XP_RULES.QUIZ_ATTEMPT);
          }
          renderView();
        });
      });

      const prevQ = document.getElementById('lis-quiz-prev');
      if (prevQ && combinedQuiz.length > 1) prevQ.addEventListener('click', () => {
        Speech.stopSpeaking();
        state.listeningPlaying = false;
        state.listeningSkillPlayingTurn = -1;
        state.listeningQuizIdx = (state.listeningQuizIdx - 1 + combinedQuiz.length) % combinedQuiz.length;
        state.listeningSkillSelected = null;
        state.listeningSkillShowTranscript = false;
        renderView();
      });

      const nextQ = document.getElementById('lis-quiz-next');
      if (nextQ && combinedQuiz.length > 1) nextQ.addEventListener('click', () => {
        Speech.stopSpeaking();
        state.listeningPlaying = false;
        state.listeningSkillPlayingTurn = -1;
        state.listeningQuizIdx = (state.listeningQuizIdx + 1) % combinedQuiz.length;
        state.listeningSkillSelected = null;
        state.listeningSkillShowTranscript = false;
        renderView();
      });

      const genAiBtn = document.getElementById('lis-generate-ai-btn');
      if (genAiBtn && activeSkill && curCh) {
        genAiBtn.addEventListener('click', async () => {
          const apiKey = C.getApiKey ? C.getApiKey() : '';
          if (!apiKey) {
            showToast('Masukkan API Key Gemini terlebih dahulu di Pengaturan.', 'warning');
            openSettingsModal();
            return;
          }
          state.listeningSkillAiLoading = true;
          renderView();
          try {
            await window.SkillQuiz.generateListeningQuizForSkill(activeSkill, curCh.part, apiKey);
            const offlineLen = (activeSkill.sampleQuiz || []).length;
            state.listeningQuizIdx = offlineLen; // newest AI item is prepended at index 0 of aiCached
            state.listeningSkillSelected = null;
            state.listeningSkillShowTranscript = false;
            Speech.playChime('success', state.settings.soundEffects);
            showToast('Soal Listening AI baru berhasil dibuat!', 'success');
          } catch (err) {
            showToast(err.message || 'Gagal membuat soal Listening AI.', 'error');
          } finally {
            state.listeningSkillAiLoading = false;
            renderView();
          }
        });
      }
    }

    // Speaking bindings (plus Bonus iBT Prep→Speak timer)
    if (state.view === 'speaking') {
      const spkTimerBtn = document.getElementById('spk-timer-start');
      if (spkTimerBtn) {
        spkTimerBtn.addEventListener('click', () => {
          if (state.speakingTimerPhase === 'idle') startSpeakingBonusTimer();
          else { stopSpeakingBonusTimer(); renderView(); }
        });
      }
      const spkPreset = document.getElementById('spk-timer-preset');
      if (spkPreset) {
        spkPreset.addEventListener('change', (e) => {
          const [p, s] = String(e.target.value || '15-45').split('-').map(Number);
          stopSpeakingBonusTimer();
          state.speakingTimerPrepSec = p || 15;
          state.speakingTimerSpeakSec = s || 45;
          renderView();
        });
      }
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
                markMissionItemDone('speaking', item.id);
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
          markMissionItemDone('speaking', item.id);
          if (state.speakingResult.score >= 75) {
            Speech.playChime('success', state.settings.soundEffects);
            addXp(C.XP_RULES.SPEAKING_GOOD, `Skor Speaking ${state.speakingResult.score}%`);
          } else {
            addXp(C.XP_RULES.SPEAKING_TRY);
          }
          renderView();
        });
      }

      const speakDoneBtn = document.getElementById('speak-mark-done');
      if (speakDoneBtn && item) {
        speakDoneBtn.addEventListener('click', () => {
          const added = markMissionItemDone('speaking', item.id);
          state.progress.speakingDone = (state.progress.speakingDone || 0) + (added ? 1 : 0);
          if (added) {
            Speech.playChime('success', state.settings.soundEffects);
            addXp(C.XP_RULES.SPEAKING_TRY, 'Prompt Speaking selesai');
          } else {
            showToast('Prompt ini sudah ditandai selesai.', 'info');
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

    // Writing (Longman 2001 3 stages + Essay Prompt Bank + AI Checklist 7 & 8) bindings
    if (state.view === 'writing') {
      const promptBank = (state.skillsWriting && state.skillsWriting.essayPromptBank) || [];
      const selectedPrompt = promptBank.find((p) => p.id === state.writingPromptId) || promptBank[0] || null;

      document.querySelectorAll('[data-wrt-stage]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.writingStageTab = btn.dataset.wrtStage;
          renderView();
        });
      });

      const promptSel = document.getElementById('wrt-prompt-select');
      if (promptSel) {
        promptSel.addEventListener('change', (e) => {
          state.writingPromptId = e.target.value;
          state.writingEssayFeedback = null;
          renderView();
        });
      }

      const ta = document.getElementById('wrt-essay-textarea');
      if (ta && selectedPrompt) {
        ta.addEventListener('input', () => {
          state.writingEssayDrafts[selectedPrompt.id] = ta.value;
          C.safeStorageSet('toefl_essay_drafts', state.writingEssayDrafts);
          const wc = document.getElementById('wrt-essay-word-count');
          if (wc) {
            wc.innerHTML = `<strong>${countWords(ta.value)}</strong> kata (target esai TOEFL: 250–300 kata)`;
          }
        });
      }

      const clearBtn = document.getElementById('wrt-clear-draft');
      if (clearBtn && selectedPrompt) {
        clearBtn.addEventListener('click', () => {
          askConfirm('Bersihkan Draf Esai?', 'Teks esai pada topik ini akan dikosongkan.', () => {
            delete state.writingEssayDrafts[selectedPrompt.id];
            C.safeStorageSet('toefl_essay_drafts', state.writingEssayDrafts);
            state.writingEssayFeedback = null;
            renderView();
          });
        });
      }

      const evalBtn = document.getElementById('wrt-eval-ai-btn');
      if (evalBtn && selectedPrompt) {
        evalBtn.addEventListener('click', () => evaluateSkillEssay(selectedPrompt));
      }
    }
  }

  // ---------- Helpers for Learning Path, Skill Quiz, Speaking Timer & Writing Eval ----------
  function openSkillCard(skillId) {
    const found = findStructureSkill(skillId);
    if (!found) return;
    if (window.SkillQuiz && typeof window.SkillQuiz.markSkillLearning === 'function') {
      window.SkillQuiz.markSkillLearning(found.skill.id);
    }
    state.activeSkillId = found.skill.id;
    const cached = window.SkillQuiz ? window.SkillQuiz.getCachedSkillQuiz(found.skill.id) : null;
    state.activeSkillQuiz = cached;
    state.activeSkillQuizShowPanel = Boolean(cached && cached.length > 0);
    state.activeSkillQuizAnswers = {};
    state.activeSkillQuizError = '';
    state.activeSkillQuizSaved = false;
    state.activeSkillQuizLoading = false;
    updateSidebarMeta();
    navigate('learn');
  }

  async function runSkillQuizGeneration(skill, part, forceRefresh) {
    if (!skill) return;
    if (!forceRefresh && window.SkillQuiz) {
      const cached = window.SkillQuiz.getCachedSkillQuiz(skill.id);
      if (cached && cached.length > 0) {
        state.activeSkillQuiz = cached;
        state.activeSkillQuizShowPanel = true;
        state.activeSkillQuizError = '';
        renderView();
        const panel = document.getElementById('skill-quiz-panel');
        if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }

    const apiKey = C.getApiKey ? C.getApiKey() : '';
    if (!apiKey) {
      state.activeSkillQuizShowPanel = true;
      state.activeSkillQuizError = 'API Key Gemini belum diisi. Masukkan API Key di Pengaturan untuk men-generate 10 soal otomatis.';
      showToast('Masukkan API Key Gemini terlebih dahulu di Pengaturan.', 'warning');
      renderView();
      return;
    }

    state.activeSkillQuizShowPanel = true;
    state.activeSkillQuizLoading = true;
    state.activeSkillQuizError = '';
    state.activeSkillQuizAnswers = {};
    state.activeSkillQuizSaved = false;
    renderView();
    const panel = document.getElementById('skill-quiz-panel');
    if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });

    try {
      const questions = await window.SkillQuiz.generateSkillQuiz(skill, part, apiKey, Boolean(forceRefresh));
      state.activeSkillQuiz = questions;
      Speech.playChime('success', state.settings.soundEffects);
      showToast(`10 soal Skill ${skill.number} berhasil dibuat & disimpan di cache!`, 'success');
    } catch (err) {
      state.activeSkillQuizError = err.message || 'Gagal mengambil soal dari Gemini API.';
      showToast(state.activeSkillQuizError, 'error');
    } finally {
      state.activeSkillQuizLoading = false;
      renderView();
    }
  }

  function stopSpeakingBonusTimer() {
    if (state.speakingTimerHandle) {
      clearInterval(state.speakingTimerHandle);
      state.speakingTimerHandle = null;
    }
    state.speakingTimerPhase = 'idle';
    state.speakingTimerRemaining = 0;
  }

  function startSpeakingBonusTimer() {
    stopSpeakingBonusTimer();
    state.speakingTimerPhase = 'prep';
    state.speakingTimerRemaining = state.speakingTimerPrepSec || 15;
    renderView();
    state.speakingTimerHandle = setInterval(() => {
      state.speakingTimerRemaining--;
      if (state.speakingTimerRemaining <= 0) {
        if (state.speakingTimerPhase === 'prep') {
          state.speakingTimerPhase = 'speak';
          state.speakingTimerRemaining = state.speakingTimerSpeakSec || 45;
          Speech.playChime('timer', state.settings.soundEffects);
          showToast('Waktu persiapan habis — mulai bicara sekarang!', 'info');
        } else {
          Speech.playChime('timer', state.settings.soundEffects);
          showToast('Waktu bicara selesai!', 'success');
          stopSpeakingBonusTimer();
        }
      }
      const disp = document.getElementById('spk-timer-display');
      if (disp) {
        const label = state.speakingTimerPhase === 'prep'
          ? '⏳ Persiapan'
          : state.speakingTimerPhase === 'speak'
            ? '🎙️ Waktu Bicara!'
            : 'Siap Dimulai';
        disp.textContent = `${label}: ${state.speakingTimerPhase === 'idle' ? `${state.speakingTimerPrepSec}d` : `${state.speakingTimerRemaining}d`}`;
      } else {
        stopSpeakingBonusTimer();
      }
    }, 1000);
  }

  function analyzeEssayChecklistLocally(text) {
    const words = countWords(text);
    const sentences = text.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
    const hasTransitions = /\b(first|furthermore|in addition|however|on the other hand|for example|for instance|in conclusion|therefore|moreover|finally)\b/i.test(text);
    const hasComplex = /\b(because|although|though|while|whereas|which|that|who|if|unless|since|when)\b/i.test(text);
    const hasCompound = /,\s*(and|but|or|so|yet|nor)\b/i.test(text);
    const checks = [
      `Jumlah kata: ${words} kata (${words >= 200 ? 'Baik' : 'Coba kembangkan hingga 250–300 kata'}).`,
      `Jumlah kalimat: ${sentences.length} kalimat.`,
      `Skill 7B (Compound/FANBOYS): ${hasCompound ? 'Terdeteksi ✓' : 'Belum terlihat — coba hubungkan ide dengan ", and / , but / , so".'}`,
      `Skill 7C (Complex Clauses): ${hasComplex ? 'Terdeteksi ✓' : 'Belum terlihat — tambahkan adverb/adjective clause (because, although, which).'}`,
      `Skill 6 (Transisi Paragraf): ${hasTransitions ? 'Terdeteksi ✓' : 'Tambahkan penanda seperti First of all, However, In conclusion.'}`,
      `Skill 8 (Grammar/Agreement/Tenses): Untuk koreksi kalimat per kalimat otomatis, masukkan API Key Gemini di Pengaturan.`
    ];
    return {
      title: 'Analisis Checklist Lokal (Mode Offline — Skills 7 & 8)',
      body: checks.join('\n')
    };
  }

  async function evaluateSkillEssay(promptObj) {
    const text = (state.writingEssayDrafts[promptObj.id] || '').trim();
    if (countWords(text) < 10) {
      showToast('Tulis minimal 10 kata terlebih dahulu.', 'warning');
      return;
    }

    const apiKey = C.getApiKey ? C.getApiKey() : '';
    if (!apiKey) {
      state.writingEssayFeedback = analyzeEssayChecklistLocally(text);
      renderView();
      return;
    }

    state.writingEssayLoading = true;
    renderView();
    try {
      const evalPrompt = C.buildWritingChecklistEvalPrompt(promptObj.prompt, text);
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
      const GEMINI_QUIZ_MODEL = "gemini-3.5-flash-lite";
       const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_QUIZ_MODEL}:generateContent?key=${apiKey}`;

       const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: evalPrompt }] }],
          generationConfig: { temperature: 0.45 }
        })
      });
      if (!resp.ok) {
        let detail = `HTTP ${resp.status}`;
        try {
          const e = await resp.json();
          if (e && e.error && e.error.message) detail = e.error.message;
        } catch (_) {}
        throw new Error(`Gagal evaluasi AI: ${detail}`);
      }
      const data = await resp.json();
      const reply =
        data &&
        data.candidates &&
        data.candidates[0] &&
        data.candidates[0].content &&
        data.candidates[0].content.parts &&
        data.candidates[0].content.parts.map((p) => p.text || '').join('\n');
      if (!reply) throw new Error('Respons evaluasi AI kosong.');

      state.writingEssayFeedback = {
        title: 'Evaluasi AI — Checklist Skills 7 & 8 (Gemini 2.5 Flash)',
        body: reply.trim()
      };
      Speech.playChime('success', state.settings.soundEffects);
      addXp(C.XP_RULES.WRITING_SUBMIT, 'Evaluasi esai selesai');
    } catch (err) {
      showToast(`${err.message} Menampilkan checklist lokal.`, 'warning');
      state.writingEssayFeedback = analyzeEssayChecklistLocally(text);
    } finally {
      state.writingEssayLoading = false;
      renderView();
    }
  }

  function speakWithToast(text, rate) {
    Speech.speak(text, {
      rate: rate || state.settings.speechRate,
      voiceName: state.settings.voiceName,
      onError: (msg) => showToast(msg, 'warning')
    });
  }

  // ---------- Gemini API Integration (Strict ETS Benchmark) ----------
  async function callGemini(promptText, useEtsSystem = true) {
    const key = (state.settings.apiKey || '').trim();
    if (!key) throw new Error('API Key Gemini belum diisi.');
    const endpoint = C.getGeminiEndpoint(state.settings.model, key);
    const body = {
      contents: [{ parts: [{ text: promptText }] }],
      generationConfig: {
        temperature: 0.65
      }
    };
    if (useEtsSystem && C.ETS_SYSTEM_INSTRUCTION) {
      body.system_instruction = {
        parts: [{ text: C.ETS_SYSTEM_INSTRUCTION }]
      };
    }
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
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
      markMissionItemDone('writing', item.id);
      addXp(C.XP_RULES.WRITING_SUBMIT, 'Analisis tulisan selesai');
      renderView();
      return;
    }

    state.writingAiLoading = true;
    renderView();
    try {
      const prompt = C.buildWritingEvalPrompt(item, text);
      const reply = await callGemini(prompt, true);
      state.writingFeedback = {
        title: 'Evaluasi ETS Writing oleh Gemini AI',
        body: reply.trim()
      };
      state.progress.writingDone = (state.progress.writingDone || 0) + 1;
      markMissionItemDone('writing', item.id);
      Speech.playChime('success', state.settings.soundEffects);
      addXp(C.XP_RULES.WRITING_SUBMIT, 'Evaluasi AI selesai');
    } catch (err) {
      showToast(`${err.message} Menampilkan analisis lokal.`, 'warning');
      state.writingFeedback = analyzeWritingLocally(text, item);
      markMissionItemDone('writing', item.id);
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
    // Nav items (sidebar & mobile bottom nav) open free mode cleanly
    document.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.view;
        if (target && Object.prototype.hasOwnProperty.call(state.missionMode, target)) {
          state.missionMode[target] = false;
        }
        navigate(target);
      });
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
        vocabEnrich: state.vocabEnrich,
        writingDrafts: state.writingDrafts,
        dailyMission: state.dailyMission,
        errorLog: state.errorLog,
        learnState: state.learnState,
        streakState: state.streakState,
        badges: state.badges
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
          if (parsed.vocabEnrich) { state.vocabEnrich = parsed.vocabEnrich; saveVocabEnrich(); }
          if (parsed.writingDrafts) { state.writingDrafts = parsed.writingDrafts; C.safeStorageSet(C.STORAGE_KEYS.WRITING_DRAFTS, state.writingDrafts); }
          if (parsed.errorLog) { state.errorLog = parsed.errorLog; saveErrorLog(); }
          if (parsed.learnState) { state.learnState = parsed.learnState; saveLearnState(); }
          if (parsed.streakState) { state.streakState = parsed.streakState; saveStreakState(); }
          if (parsed.badges) { state.badges = parsed.badges; C.safeStorageSet(C.STORAGE_KEYS.BADGES, state.badges); }
          if (parsed.dailyMission) { state.dailyMission = parsed.dailyMission; saveDailyMission(); }
          ensureDailyMission(false);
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
        'XP, 2-level streak, kurikulum Day 1–90, Error Log, badge, kata hafal, draf tulisan, dan soal tambahan AI akan dihapus dari browser ini.',
        () => {
          state.progress = { xp: 0, streak: 0, lastStudyDate: todayStr(), quizAnswered: 0, quizCorrect: 0, listeningDone: 0, speakingDone: 0, writingDone: 0, aiGeneratedCount: 0 };
          state.customData = { vocabulary: [], reading: [], listening: [], speaking: [], writing: [] };
          state.vocabState = {};
          state.vocabEnrich = {};
          state.vocabAutoFillLoading = {};
          state.vocabAutoFillError = {};
          state.writingDrafts = {};
          state.errorLog = {};
          state.learnState = { currentDay: 1, completedDays: {}, lastAdvancedDate: '' };
          state.streakState = { minimalStreak: 0, bestMinimalStreak: 0, lastMinimalDate: '', fullStreak: 0, bestFullStreak: 0, lastFullDate: '', history: {} };
          state.badges = {};
          state.dailyMission = null;
          state.missionMode = { vocabulary: false, reading: false, listening: false, speaking: false, writing: false };
          saveErrorLog();
          saveLearnState();
          saveStreakState();
          C.safeStorageSet(C.STORAGE_KEYS.BADGES, {});
          C.safeStorageSet(C.STORAGE_KEYS.VOCAB_STATE, {});
          C.safeStorageSet(C.STORAGE_KEYS.VOCAB_ENRICH, {});
          C.safeStorageSet(C.STORAGE_KEYS.WRITING_DRAFTS, {});
          C.safeStorageSet(C.STORAGE_KEYS.DAILY_MISSION, null);
          saveCustomData();
          saveProgress();
          ensureDailyMission(true);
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

  function checkMidnightRollover() {
    if (state.dataLoading || !state.dailyMission) return;
    if (state.dailyMission.date !== todayStr()) {
      ensureDailyMission(false);
      showToast('Hari baru! Misi Harian telah direset & paket baru sudah siap.', 'info');
      renderView();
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
    ensureDailyMission(false);
    renderView();

    // Auto-reset cleanly at local midnight or when tab regains focus on a new day
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) checkMidnightRollover();
    });
    if (state.dateCheckHandle) clearInterval(state.dateCheckHandle);
    state.dateCheckHandle = setInterval(checkMidnightRollover, 60000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
