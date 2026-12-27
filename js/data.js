/* ==========================================================================
   LinguaFlow - Data Manifest & Skill JSON Loader
   Seluruh data materi dimuat dari file JSON lokal di ./data/:
   - Existing: vocab.json (NGSL flashcards - tidak diubah), reading.json,
     structure.json, listening.json, speaking.json, writing.json,
     dictionary.json, learn.json
   - New Skills (Longman 2001):
     * ./data/skills_structure.json (Part A: 1-19, Part B: 20-60)
     * ./data/skills_listening.json (Part A: 1-17, Part B: 18-22, Part C: 23-27)
     * ./data/listening_sample_quiz.json (sampleQuiz lis_03 - lis_27)
     * ./data/skills_writing.json (Before, While, After Writing + essayPromptBank)
   ========================================================================== */
(function (global) {
  'use strict';

  const SKILL_FILES = {
    skillsStructure: './data/skills_structure.json',
    skillsListening: './data/skills_listening.json',
    listeningSampleQuiz: './data/listening_sample_quiz.json',
    skillsWriting: './data/skills_writing.json'
  };

  async function fetchJsonSafe(url) {
    const resp = await fetch(url, { cache: 'no-cache' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} (${url})`);
    return resp.json();
  }

  function mergeListeningSampleQuiz(skillsListeningData, sampleQuizMap) {
    if (!skillsListeningData || !Array.isArray(skillsListeningData.chapters)) {
      return skillsListeningData;
    }
    const quizMap = sampleQuizMap && typeof sampleQuizMap === 'object' ? sampleQuizMap : {};
    return Object.assign({}, skillsListeningData, {
      chapters: skillsListeningData.chapters.map((ch) =>
        Object.assign({}, ch, {
          skills: (ch.skills || []).map((sk) => {
            const hasInline = Array.isArray(sk.sampleQuiz) && sk.sampleQuiz.length > 0;
            const external = Array.isArray(quizMap[sk.id]) ? quizMap[sk.id] : [];
            return Object.assign({}, sk, {
              sampleQuiz: hasInline ? sk.sampleQuiz : external
            });
          })
        })
      )
    });
  }

  async function loadSkillData() {
    const keys = Object.keys(SKILL_FILES);
    const settled = await Promise.allSettled(keys.map((k) => fetchJsonSafe(SKILL_FILES[k])));
    const loaded = {};
    const failed = [];
    settled.forEach((res, idx) => {
      const k = keys[idx];
      if (res.status === 'fulfilled') loaded[k] = res.value;
      else failed.push(SKILL_FILES[k]);
    });

    const mergedListening = mergeListeningSampleQuiz(
      loaded.skillsListening || null,
      loaded.listeningSampleQuiz || {}
    );

    global.InitialData.skillsStructure = loaded.skillsStructure || null;
    global.InitialData.skillsListening = mergedListening || null;
    global.InitialData.listeningSampleQuiz = loaded.listeningSampleQuiz || {};
    global.InitialData.skillsWriting = loaded.skillsWriting || null;

    return {
      skillsStructure: global.InitialData.skillsStructure,
      skillsListening: global.InitialData.skillsListening,
      listeningSampleQuiz: global.InitialData.listeningSampleQuiz,
      skillsWriting: global.InitialData.skillsWriting,
      failed
    };
  }

  global.InitialData = {
    source: 'json',
    files: {
      vocabulary: './data/vocab.json',
      reading: './data/reading.json',
      structure: './data/structure.json',
      listening: './data/listening.json',
      speaking: './data/speaking.json',
      writing: './data/writing.json',
      dictionary: './data/dictionary.json',
      learn: './data/learn.json',
      skillsStructure: SKILL_FILES.skillsStructure,
      skillsListening: SKILL_FILES.skillsListening,
      listeningSampleQuiz: SKILL_FILES.listeningSampleQuiz,
      skillsWriting: SKILL_FILES.skillsWriting
    },
    learn: [],
    vocabulary: [],
    reading: [],
    structure: [],
    listening: [],
    speaking: [],
    writing: [],
    skillsStructure: null,
    skillsListening: null,
    listeningSampleQuiz: {},
    skillsWriting: null,
    bonusPacks: { vocabulary: [], reading: [], listening: [], speaking: [], writing: [] },
    miniDictionary: {},
    loadSkillData,
    mergeListeningSampleQuiz
  };
})(window);
