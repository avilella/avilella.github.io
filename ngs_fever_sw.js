// NGS+X Fever service worker: makes the game an installable app that starts at once and plays offline (the PWA,
// and the Google Play app, which opens the same pages). The game pages come from the cache straight away and are
// refreshed in the background; when a new build has arrived the page is told, so it can offer a reload. Three.js
// (used by ngs_fever.html) and the fonts are cached the first time they load. Analytics requests pass straight through.
const CACHE = 'ngs-fever-v1';
const START = 'ngs_fever_offline.html';
const PRECACHE = [START, 'ngs_fever.webmanifest', 'icons/ngs_fever-180.png', 'icons/ngs_fever-192.png', 'icons/ngs_fever-512.png', 'icons/ngs_fever-maskable-512.png'];
const RUNTIME = /^https:\/\/(cdn\.jsdelivr\.net\/npm\/three@|fonts\.googleapis\.com\/|fonts\.gstatic\.com\/)/;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && /\/ngs_fever[^/]*\.html$/.test(url.pathname)) e.respondWith(page(e, url));
  else if (url.origin === location.origin && PRECACHE.some(p => url.pathname === new URL(p, location).pathname)) e.respondWith(fresh(e, url.href));
  else if (RUNTIME.test(req.url)) e.respondWith(cacheFirst(req));
});

// A game page: the cached copy at once, a fresh one into the cache for next time. Offline and never cached (say
// ngs_fever.html, which needs Three.js from the CDN), the self-contained offline build stands in.
async function page(e, url) {
  const cache = await caches.open(CACHE);
  const key = url.origin + url.pathname;   // ?source=twa, utm_* tags: the same page
  const hit = await cache.match(key);
  const net = fetch(e.request).then(async res => {
    if (res.ok) {
      const changed = hit && (hit.headers.get('etag') || hit.headers.get('last-modified')) !== (res.headers.get('etag') || res.headers.get('last-modified'));
      await cache.put(key, res.clone());
      if (changed) {
        const client = await self.clients.get(e.resultingClientId || e.clientId);
        if (client) client.postMessage({ type: 'updated' });
      }
    }
    return res;
  });
  if (hit) { e.waitUntil(net.catch(() => null)); return hit; }
  return net.catch(async () => (await cache.match(START)) || Response.error());
}
// Manifest and icons: the network when online (so changes show), the cache otherwise.
async function fresh(e, key) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(e.request);
    if (res.ok) e.waitUntil(cache.put(key, res.clone()));
    return res;
  } catch {
    return (await cache.match(key)) || Response.error();
  }
}
// Versioned libraries and fonts never change.
async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}
