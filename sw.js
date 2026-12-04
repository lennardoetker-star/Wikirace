// Wikirace – Service Worker
// Eigene Dateien immer frisch aus dem Netz (Updates kommen sofort an), ohne Netz die gespeicherte Version.
// Wikipedia und die Verbindungen zwischen den Spielern laufen am Cache vorbei.
const CACHE = 'wikirace-v12';
const FILES = ['./', './index.html', './style.css', './app.js', './net.js', './friends.js', './articles.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-64.png'];
const PEERJS = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
const QRLIB = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js';
const CDN = [PEERJS, QRLIB];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((u) => new Request(u, { cache: 'reload' }))).then(() => Promise.all(CDN.map((u) => c.add(u).catch(() => {})))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const own = url.origin === self.location.origin;
  if (!own && !CDN.includes(req.url)) return; // Wikipedia, Bilder usw. normal laden
  e.respondWith(
    fetch(req, own ? { cache: 'no-store' } : undefined).then((res) => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: own }).then((r) => r || caches.match('./index.html')))
  );
});
