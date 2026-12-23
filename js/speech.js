/* ==========================================================================
   LinguaFlow - Speech Engine (Web Speech API TTS, STT & Audio Chimes)
   Graceful fallback when browsers do not support SpeechRecognition / TTS.
   ========================================================================== */
(function (global) {
  'use strict';

  const SpeechRecognitionCtor =
    window.SpeechRecognition || window.webkitSpeechRecognition || null;

  const hasTTS = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';
  const hasSTT = Boolean(SpeechRecognitionCtor);

  let availableVoices = [];
  let activeRecognition = null;
  let audioCtx = null;

  function loadVoices() {
    if (!hasTTS) return [];
    try {
      const list = window.speechSynthesis.getVoices() || [];
      // Prioritize English voices for natural pronunciation
      const english = list.filter((v) => /^en([-_]|$)/i.test(v.lang));
      availableVoices = english.length > 0 ? english : list;
      return availableVoices;
    } catch (_) {
      return [];
    }
  }

  if (hasTTS) {
    loadVoices();
    try {
      window.speechSynthesis.onvoiceschanged = () => {
        loadVoices();
        if (typeof global.onVoicesUpdated === 'function') {
          global.onVoicesUpdated(availableVoices);
        }
      };
    } catch (_) {
      // Ignore in restricted environments
    }
  }

  function getVoices() {
    if (availableVoices.length === 0) loadVoices();
    return availableVoices;
  }

  function pickVoice(preferredName) {
    const list = getVoices();
    if (!list.length) return null;
    if (preferredName) {
      const exact = list.find((v) => v.name === preferredName);
      if (exact) return exact;
    }
    const preferredPatterns = [
      /Google US English/i,
      /Microsoft Aria/i,
      /Microsoft Jenny/i,
      /Samantha/i,
      /en-US/i,
      /en-GB/i
    ];
    for (const pat of preferredPatterns) {
      const match = list.find((v) => pat.test(v.name) || pat.test(v.lang));
      if (match) return match;
    }
    return list[0];
  }

  function stopSpeaking() {
    if (!hasTTS) return;
    try {
      window.speechSynthesis.cancel();
    } catch (_) {
      // Ignore errors from browser implementations
    }
  }

  function speak(text, options) {
    const opts = Object.assign(
      {
        rate: 0.95,
        pitch: 1.0,
        voiceName: '',
        onStart: null,
        onEnd: null,
        onError: null
      },
      options || {}
    );

    const cleanText = String(text || '')
      .replace(/_{2,}/g, ' blank ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanText) {
      if (typeof opts.onEnd === 'function') opts.onEnd();
      return false;
    }

    if (!hasTTS) {
      if (typeof opts.onError === 'function') {
        opts.onError('Browser ini belum mendukung pemutar suara otomatis (Text-to-Speech). Silakan baca transkrip yang tersedia.');
      }
      return false;
    }

    try {
      stopSpeaking();
      const utterance = new window.SpeechSynthesisUtterance(cleanText);
      const voice = pickVoice(opts.voiceName);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang || 'en-US';
      } else {
        utterance.lang = 'en-US';
      }
      utterance.rate = Math.max(0.5, Math.min(1.6, Number(opts.rate) || 0.95));
      utterance.pitch = Math.max(0.7, Math.min(1.3, Number(opts.pitch) || 1.0));

      let finished = false;
      const finishOnce = (cb, arg) => {
        if (finished) return;
        finished = true;
        if (typeof cb === 'function') cb(arg);
      };

      utterance.onstart = () => {
        if (typeof opts.onStart === 'function') opts.onStart();
      };
      utterance.onend = () => finishOnce(opts.onEnd);
      utterance.onerror = (event) => {
        // 'canceled' and 'interrupted' are expected when user stops/switches audio
        if (event && (event.error === 'canceled' || event.error === 'interrupted')) {
          finishOnce(opts.onEnd);
          return;
        }
        finishOnce(opts.onError, 'Gagal memutar audio di browser ini. Coba tekan putar ulang atau gunakan browser Chrome/Edge.');
      };

      window.speechSynthesis.speak(utterance);
      return true;
    } catch (_) {
      if (typeof opts.onError === 'function') {
        opts.onError('Audio tidak tersedia pada perangkat ini.');
      }
      return false;
    }
  }

  function stopListening() {
    if (activeRecognition) {
      try {
        activeRecognition.stop();
      } catch (_) {
        // Ignore already stopped
      }
      activeRecognition = null;
    }
  }

  function startListening(options) {
    const opts = Object.assign(
      {
        lang: 'en-US',
        onStart: null,
        onResult: null,
        onEnd: null,
        onError: null
      },
      options || {}
    );

    if (!hasSTT) {
      if (typeof opts.onError === 'function') {
        opts.onError('unsupported', 'Browser ini tidak mendukung SpeechRecognition. Gunakan mode ketik manual atau evaluasi mandiri di bawah.');
      }
      return false;
    }

    stopSpeaking();
    stopListening();

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = opts.lang;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let gotFinal = false;

      recognition.onstart = () => {
        if (typeof opts.onStart === 'function') opts.onStart();
      };

      recognition.onresult = (event) => {
        let interim = '';
        let finalText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const txt = res[0] ? res[0].transcript : '';
          if (res.isFinal) {
            finalText += txt + ' ';
            gotFinal = true;
          } else {
            interim += txt;
          }
        }
        if (typeof opts.onResult === 'function') {
          opts.onResult({
            interim: interim.trim(),
            finalText: finalText.trim(),
            isFinal: gotFinal
          });
        }
      };

      recognition.onerror = (event) => {
        const code = (event && event.error) || 'unknown';
        const messages = {
          'not-allowed': 'Izin mikrofon ditolak. Aktifkan izin mikrofon di browser atau gunakan mode ketik manual.',
          'service-not-allowed': 'Layanan pengenalan suara diblokir browser. Gunakan mode ketik manual.',
          'no-speech': 'Suara belum terdeteksi. Coba bicara lebih dekat ke mikrofon.',
          'audio-capture': 'Mikrofon tidak ditemukan pada perangkat ini. Gunakan mode ketik manual.',
          'network': 'Pengenalan suara memerlukan koneksi internet. Gunakan mode ketik manual.',
          'aborted': 'Perekaman dihentikan.'
        };
        if (typeof opts.onError === 'function' && code !== 'aborted') {
          opts.onError(code, messages[code] || 'Gagal merekam suara. Silakan coba lagi atau gunakan mode ketik manual.');
        }
      };

      recognition.onend = () => {
        activeRecognition = null;
        if (typeof opts.onEnd === 'function') opts.onEnd();
      };

      activeRecognition = recognition;
      recognition.start();
      return true;
    } catch (_) {
      activeRecognition = null;
      if (typeof opts.onError === 'function') {
        opts.onError('exception', 'Mikrofon tidak bisa dimulai. Gunakan mode ketik manual.');
      }
      return false;
    }
  }

  function normalizeWord(w) {
    return String(w || '')
      .toLowerCase()
      .replace(/[^a-z0-9']/g, '')
      .trim();
  }

  function evaluateSpeech(targetText, spokenText) {
    const targetWords = String(targetText || '').split(/\s+/).filter(Boolean);
    const spokenNorm = String(spokenText || '')
      .split(/\s+/)
      .map(normalizeWord)
      .filter(Boolean);

    const remaining = spokenNorm.slice();
    let matchedCount = 0;

    const wordDiff = targetWords.map((rawWord) => {
      const clean = normalizeWord(rawWord);
      const foundIdx = remaining.indexOf(clean);
      if (clean && foundIdx !== -1) {
        matchedCount++;
        remaining.splice(foundIdx, 1);
        return { word: rawWord, status: 'match' };
      }
      // Slight fuzzy match for close pronunciation (edit distance <= 1 for words >= 4 chars)
      if (clean.length >= 4) {
        const fuzzyIdx = remaining.findIndex((s) => levenshtein(clean, s) <= 1);
        if (fuzzyIdx !== -1) {
          matchedCount += 0.7;
          remaining.splice(fuzzyIdx, 1);
          return { word: rawWord, status: 'close' };
        }
      }
      return { word: rawWord, status: 'miss' };
    });

    const total = Math.max(1, targetWords.length);
    const score = Math.min(100, Math.round((matchedCount / total) * 100));

    return {
      score,
      matchedCount: Math.round(matchedCount),
      totalCount: targetWords.length,
      wordDiff,
      extraWords: remaining
    };
  }

  function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    return dp[m][n];
  }

  function playChime(type, enabled) {
    if (enabled === false) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }

      const now = audioCtx.currentTime;
      const playTone = (freq, startOffset, duration, gainPeak) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(0.0001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(gainPeak, now + startOffset + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration + 0.02);
      };

      if (type === 'success') {
        playTone(523.25, 0, 0.14, 0.07);
        playTone(659.25, 0.09, 0.18, 0.07);
      } else if (type === 'error') {
        playTone(280, 0, 0.16, 0.06);
        playTone(220, 0.11, 0.22, 0.05);
      } else if (type === 'timer') {
        playTone(587.33, 0, 0.22, 0.09);
        playTone(783.99, 0.18, 0.25, 0.09);
        playTone(1046.5, 0.38, 0.45, 0.08);
      } else if (type === 'flip') {
        playTone(420, 0, 0.06, 0.03);
      }
    } catch (_) {
      // Ignore autoplay / AudioContext errors silently
    }
  }

  global.SpeechEngine = {
    hasTTS,
    hasSTT,
    getVoices,
    speak,
    stopSpeaking,
    startListening,
    stopListening,
    evaluateSpeech,
    playChime,
    normalizeWord
  };
})(window);
