/* 2048 PWA service worker: cache the whole app shell so the game works offline. */
const CACHE_NAME = '2048-app-v10';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './style/main.css',
  './style/fonts/ClearSans-Bold-webfont.woff',
  './style/fonts/ClearSans-Light-webfont.woff',
  './style/fonts/ClearSans-Regular-webfont.woff',
  './js/bind_polyfill.js',
  './js/classlist_polyfill.js',
  './js/animframe_polyfill.js',
  './js/keyboard_input_manager.js',
  './js/html_actuator.js',
  './js/grid.js',
  './js/tile.js',
  './js/local_storage_manager.js',
  './js/game_manager.js',
  './js/application.js',
  './js/mode_manager.js',
  './js/track_game.js',
  './favicon.ico',
  './meta/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon-180.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // let cross-origin (fonts CDN etc.) pass through

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached; // offline-first: serve from cache when possible
      return fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match('./index.html')); // navigation fallback when fully offline
    })
  );
});