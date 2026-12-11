/* Spatial Hologram service worker — versioned precache + cache-first offline shell.
 * The precache list and build version are injected at build time (vite.config.ts).
 * No analytics, no third-party requests. */
const VERSION = '__BUILD_VERSION__';
const PRECACHE = /** @type {string[]} */ (__PRECACHE_MANIFEST__);
const CACHE = `spatial-hologram-${VERSION}`;
const CHAR_CACHE = 'spatial-characters-v1'; // not version-scoped: a character file never changes in place
const SCOPE = new URL(self.registration.scope);
const toUrl = (p) => new URL(p, SCOPE).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // add one by one so a single failure is reported precisely instead of failing silently
      for (const p of PRECACHE) {
        const url = toUrl(p);
        if (await cache.match(url, { ignoreVary: true })) continue;
        const res = await fetch(url, { cache: 'reload' });
        if (!res.ok) throw new Error(`precache failed ${res.status} ${p}`);
        await cache.put(url, res);
      }
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('spatial-hologram-') && k !== CACHE) await caches.delete(k);
      // optional characters: only an older character-cache generation is dropped (a new app version keeps it)
      for (const k of await caches.keys()) if (k.startsWith('spatial-characters-') && k !== CHAR_CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', async (event) => {
  const msg = event.data || {};
  if (msg.type === 'SKIP_WAITING') return self.skipWaiting();
  if (msg.type === 'STATUS') {
    const cache = await caches.open(CACHE);
    const missing = [];
    for (const p of PRECACHE) if (!(await cache.match(toUrl(p), { ignoreVary: true }))) missing.push(p);
    event.ports[0]?.postMessage({ version: VERSION, total: PRECACHE.length, missing, ready: missing.length === 0 });
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      if (req.mode === 'navigate') {
        try {
          const net = await fetch(req);
          return net;
        } catch {
          return (await cache.match(toUrl('index.html'), { ignoreVary: true })) || Response.error();
        }
      }
      // ignoreVary: dev/preview servers send `Vary: Origin`; module scripts are CORS requests with an
      // Origin header, so a strict match would miss every precached asset offline.
      const hit = await cache.match(req, { ignoreSearch: true, ignoreVary: true });
      if (hit) return hit;
      // optional characters: cached on first successful load (kept across app versions), then offline
      if (url.pathname.includes('/characters/extra/')) {
        const chars = await caches.open(CHAR_CACHE);
        const got = await chars.match(req, { ignoreSearch: true, ignoreVary: true });
        if (got) return got;
        try {
          const net = await fetch(req);
          if (net.ok) await chars.put(req, net.clone());
          return net;
        } catch {
          return Response.error();
        }
      }
      try {
        return await fetch(req);
      } catch {
        return Response.error();
      }
    })(),
  );
});
