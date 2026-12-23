/* Spatial Hologram service worker — versioned precache + cache-first app shell.
 * The precache list, the content hashes and the build version are injected at build time (vite.config.ts).
 * One version at a time: the page and every file it uses come from the cache of the worker that controls it (a new page on
 * old model / WASM files is never possible). A new version installs in the background and is offered by the app.
 * No analytics, no third-party requests. */
const VERSION = '__BUILD_VERSION__';
const PRECACHE = /** @type {string[]} */ (__PRECACHE_MANIFEST__);
/** first 32 hex digits of each file's SHA-256 */
const HASHES = /** @type {Record<string, string>} */ (__PRECACHE_HASHES__);
const PREFIX = 'spatial-hologram-';
const CACHE = PREFIX + VERSION;
const CHAR_CACHE = 'spatial-characters-v1'; // not version-scoped: a stored copy stays good when a smaller file of the same character is published
const SCOPE = new URL(self.registration.scope);
const toUrl = (p) => new URL(p, SCOPE).href;
// ignoreVary: dev/preview servers send `Vary: Origin`; module scripts are CORS requests with an Origin header, so a strict
// match would miss every precached asset offline.
const LOOSE = { ignoreVary: true };

/** is this response exactly the file the build produced? */
async function isFile(res, path) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await res.clone().arrayBuffer()));
  return Array.from(d.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('') === HASHES[path];
}
/** an unchanged file of an installed version (an update downloads only what changed) */
async function installedCopy(path, url) {
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX) || name === CACHE) continue;
    const hit = await (await caches.open(name)).match(url, LOOSE);
    if (hit && (await isFile(hit, path))) return hit;
  }
  return null;
}
async function download(path, url) {
  // right after a deploy a server can still answer with the previous file: ask once more past its cache, and never install a
  // mixed version (the browser retries the whole installation at its next update check)
  for (const from of [url, `${url}?v=${VERSION}`]) {
    const res = await fetch(from, { cache: 'reload' });
    if (!res.ok) throw new Error(`precache failed ${res.status} ${path}`);
    if (await isFile(res, path)) return res;
  }
  throw new Error(`precache mismatch ${path}`);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // add one by one so a single failure is reported precisely instead of failing silently
      for (const p of PRECACHE) {
        const url = toUrl(p);
        if (await cache.match(url, LOOSE)) continue;
        await cache.put(url, (await installedCopy(p, url)) ?? (await download(p, url)));
      }
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) {
        // older versions, and older generations of the optional characters (a new app version keeps the current one)
        if ((k.startsWith(PREFIX) && k !== CACHE) || (k.startsWith('spatial-characters-') && k !== CHAR_CACHE)) await caches.delete(k);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
  if (msg.type === 'STATUS')
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE);
        const missing = [];
        for (const p of PRECACHE) if (!(await cache.match(toUrl(p), LOOSE))) missing.push(p);
        event.ports[0]?.postMessage({ version: VERSION, total: PRECACHE.length, missing, ready: missing.length === 0 });
      })(),
    );
});

/** the app page: always this version's shell — it never waits for the network (a stalled connection, a 5xx answer) */
async function page(req, url) {
  const shell = async () => (await caches.open(CACHE)).match(toUrl('index.html'), LOOSE);
  if (url.pathname === SCOPE.pathname || url.pathname === `${SCOPE.pathname}index.html`) {
    const hit = await shell();
    if (hit) return hit;
  }
  try {
    return await fetch(req);
  } catch {
    return (await shell()) || Response.error();
  }
}

/** optional characters (3 – 5 MB each): cached on first successful load, kept across app versions, then offline */
async function character(event) {
  const chars = await caches.open(CHAR_CACHE);
  const hit = await chars.match(event.request, { ...LOOSE, ignoreSearch: true });
  if (hit) return hit;
  try {
    const net = await fetch(event.request);
    // stored alongside: the page gets the file as it arrives (its progress bar), not after it is complete
    if (net.ok) event.waitUntil(chars.put(event.request, net.clone()).catch(() => {}));
    return net;
  } catch {
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  if (req.mode === 'navigate') return event.respondWith(page(req, url));
  event.respondWith(
    (async () => {
      const hit = await (await caches.open(CACHE)).match(req, { ...LOOSE, ignoreSearch: true });
      if (hit) return hit;
      if (url.pathname.includes('/characters/extra/')) return character(event);
      try {
        return await fetch(req);
      } catch {
        return Response.error();
      }
    })(),
  );
});
