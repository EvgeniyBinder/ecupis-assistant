/* Service worker демо-прототипа: сначала сеть, при её отсутствии — кеш (офлайн).
 * ASSETS кешируются при установке; остальные файлы — при первом открытии. */
'use strict';

const CACHE = 'ecupis-demo-v3';

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './client/',
  './client/index.html',
  './client/client.css',
  './client/client.js',
  './operator/',
  './operator/index.html',
  './operator/operator.css',
  './operator/operator.js',
  './b2b/',
  './b2b/index.html',
  './b2b/b2b.css',
  './b2b/b2b.js',
  './roi/',
  './roi/index.html',
  './roi/roi.css',
  './roi/roi.js',
  './stand/',
  './stand/index.html',
  './stand/stand.css',
  './stand/stand.js',
  './shared/tokens.css',
  './shared/data.js',
  './shared/logic.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Сначала сеть: при запущенном сервере всегда свежая версия демо, и каждый открытый
  // файл (в том числе новые экраны) попадает в кеш. Без сервера — из кеша (офлайн).
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true })
        .then((cached) => cached || Response.error()))
  );
});
