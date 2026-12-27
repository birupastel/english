/* ==========================================================================
   LinguaFlow - Service Worker (Offline App Shell Cache)
   ========================================================================== */
const CACHE_NAME = 'linguaflow-v6';
const APP_SHELL = [
  './',
  './index.html',
  './style.css',
  './manifest.json',
  './js/config.js',
  './js/data.js',
  './js/speech.js',
  './js/quiz.js',
  './js/app.js',
  './data/learn.json',
  './data/skills_structure.json',
  './data/skills_listening.json',
  './data/listening_sample_quiz.json',
  './data/skills_writing.json',
  './data/vocab.json',
  './data/reading.json',
  './data/structure.json',
  './data/listening.json',
  './data/speaking.json',
  './data/writing.json',
  './data/dictionary.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never cache external API calls (Gemini API, etc.)
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((resp) => {
          if (!resp || resp.status !== 200 || resp.type !== 'basic') return resp;
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          return resp;
        })
        .catch(() => caches.match('./index.html'));
    })
  );
});
