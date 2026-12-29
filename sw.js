/* Only the Jetour app's own cache is managed here. */
const CACHE = 'jetour-connect-shell-v65-status-recovery';
const PREFIX = 'jetour-connect-shell-';
const SHELL = [
  './',
  './assets/studio.webp',
  './assets/vehicle/front-quarter-studio-off.webp',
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
  './assets/vehicle/top.png',
  './assets/vehicle/cabin.webp'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map(url => new Request(url, {cache:'reload'})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (request.mode === 'navigate') {
      try {
        const response = await fetch(request, {cache:"no-store"});
        if (response.ok) await cache.put('./index.html', response.clone()).catch(() => {});
        if (response.status < 500) return response;
        return await cache.match('./index.html') || response;
      } catch {
        return await cache.match('./index.html') || Response.error();
      }
    }
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    } catch { return Response.error(); }
  })());
});

self.addEventListener('push',event=>{let data={};try{data=event.data?event.data.json():{}}catch{}const title=data.title||'Jetour Connect';event.waitUntil(self.registration.showNotification(title,{body:data.body||'Откройте приложение, чтобы проверить автомобиль.',icon:'./assets/app-icon.png',badge:'./assets/app-icon.png',tag:data.tag||'jetour-notification',data:{url:data.url||self.registration.scope},renotify:false}))});
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{const target=event.notification.data?.url||self.registration.scope;const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});const tab=tabs.find(client=>client.url.startsWith(self.registration.scope));if(tab){await tab.focus();if('navigate' in tab&&target)await tab.navigate(target);return}return self.clients.openWindow(target)})())});
