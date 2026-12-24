// غيّر الرقم عند كل تحديث
const APP_CACHE = 'atlas-app-v3';
const LIB_CACHE = 'atlas-lib-v2';
const APP_SHELL = ['./', './index.html', './style.css', './data.js', './app.js', './manifest.json',
  './icon-192.png', './icon-512.png', './icon-maskable.png'];
const LIBS = [
  'https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js',
  'https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js',
  'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json'
];
const CDN_HOSTS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', event => event.waitUntil((async () => {
  const app = await caches.open(APP_CACHE);
  // غياب ملف واحد لا يوقف التحديث كله
  await Promise.all(APP_SHELL.map(url => app.add(url).catch(() => {})));
  const lib = await caches.open(LIB_CACHE);
  await Promise.all(LIBS.map(url => lib.add(url).catch(() => {})));
  await self.skipWaiting();
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => k.startsWith('atlas-') && k !== APP_CACHE && k !== LIB_CACHE).map(k => caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // المكتبات والأعلام والخطوط: من المخزن أولاً (روابطها ثابتة الإصدار)
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith((async () => {
      const cache = await caches.open(LIB_CACHE);
      const hit = await cache.match(request.url);
      if (hit) return hit;
      const res = await fetch(request.url, { mode: 'cors' });
      if (res.ok) await cache.put(request.url, res.clone());
      return res;
    })());
    return;
  }
  if (url.origin !== self.location.origin) return;

  // ملفات التطبيق: من الشبكة أولاً لتصل التحديثات، ثم المخزن دون اتصال
  event.respondWith((async () => {
    const cache = await caches.open(APP_CACHE);
    try {
      const res = await fetch(request);
      if (res.ok) await cache.put(request, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(request, { ignoreSearch: true }) ||
        (request.mode === 'navigate' && await cache.match('./index.html'));
      if (hit) return hit;
      throw err;
    }
  })());
});
