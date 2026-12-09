// Offline support: once the app has been opened with signal, it keeps working
// in a gym basement with none.
//  - Page navigations: network first (so updates arrive), cache fallback.
//  - Everything else (JS/CSS, MediaPipe WASM, the pose model): cache first.
const CACHE = 'formcheck-v1';
// ignoreVary: hosts send "Vary: Origin", but a module script request carries an
// Origin header and a plain fetch doesn't; without this they never match offline.
const MODEL_HOST = 'storage.googleapis.com';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin && url.hostname !== MODEL_HOST) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((r) => r || caches.match('./', { ignoreVary: true }))),
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true, ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
