const CACHE = 'jetour-connect-shell-v39-static';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/app-icon.png',
  './assets/jetour-cover.png',
  './assets/vehicle/scene.css',
  './assets/vehicle/scene.js',
  './assets/vehicle/front-quarter.png',
  './assets/vehicle/rear-quarter.png',
  './assets/vehicle/front.png',
  './assets/vehicle/rear.png',
  './assets/vehicle/side.png',
  './assets/vehicle/top.png'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(response => {
        if (response.ok) { const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put('./index.html', copy)); }
        return response;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response.ok) { const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(request, copy)); }
      return response;
    }))
  );
});

