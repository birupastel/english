/* ==========================================================================
   LinguaFlow - Data Manifest Stub
   Seluruh data materi telah dipindahkan ke file JSON terpisah di ./data/:
   - ./data/vocab.json
   - ./data/reading.json
   - ./data/structure.json
   - ./data/listening.json
   - ./data/speaking.json
   - ./data/writing.json
   - ./data/dictionary.json
   - ./data/learn.json
   js/app.js memuat file JSON tersebut menggunakan fetch() dan menggabungkannya
   dengan data tambahan pengguna di localStorage.
   ========================================================================== */
(function (global) {
  'use strict';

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
      learn: './data/learn.json'
    },
    learn: [],
    vocabulary: [],
    reading: [],
    structure: [],
    listening: [],
    speaking: [],
    writing: [],
    bonusPacks: { vocabulary: [], reading: [], listening: [], speaking: [], writing: [] },
    miniDictionary: {}
  };
})(window);
