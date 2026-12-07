// Offline support.
//  - App files and d/manifest.json: network first, so updates show up at once.
//  - Data chunks (d/<build>/...): cache first. A build's chunks never change
//    (each monthly build has its own folder), so anything already viewed works
//    offline. Older builds' chunks are cleared when a new build appears.
const SHELL = 'flis-shell-v7';
const DATA = 'flis-data';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icon.svg',
  'scanner.js', 'ocr.js', 'vendor/zxing-reader.js', 'vendor/zxing_reader.wasm'];
// The text reader (vendor/tesseract, ~4-5 MB) is cached the first time it is used.

self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k)))));
  self.clients.claim();
});

const BUILD_RE = /\/d\/(\d+)\//;
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const build = url.pathname.match(BUILD_RE);
  if (build) { e.respondWith(dataFirst(e.request, build[1])); return; }
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(SHELL).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request)));
});

async function dataFirst(req, build) {
  const cache = await caches.open(DATA);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    await cache.put(req, res.clone());
    // Drop chunks from earlier builds.
    for (const k of await cache.keys()) {
      const b = new URL(k.url).pathname.match(BUILD_RE);
      if (b && b[1] !== build) cache.delete(k);
    }
  }
  return res;
}
