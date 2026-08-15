/* ShadowSAT service worker — offline shell caching.
 * The entire engine + content bank is bundled into the app JS, and learner data
 * lives in IndexedDB, so caching the shell/assets makes the full loop work offline
 * after the first load. Cache-first for same-origin GETs, network fallback to the
 * cached app shell. No network is ever required for the core intelligence. */
const CACHE = 'shadowsat-shell-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch (err) {
        const shell = await cache.match('/index.html');
        if (shell) return shell;
        throw err;
      }
    })(),
  );
});
