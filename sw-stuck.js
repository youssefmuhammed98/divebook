// TEMPORARY — a stand-in for the old cache-first worker that put phones on the
// «نسخة مخلوطة» screen on 1 Jan. It answers /js/app.js from a cache holding the
// previous build, which is exactly the mixture the repair has to survive.
// Deleted from the repo as soon as the proof is taken.
const STUCK = 'stuck-v1';
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(STUCK).then((c) =>
      fetch('/js/app.js', { cache: 'reload' })
        .then((r) => r.text())
        .then((t) => c.put('/js/app.js', new Response(t.replace(/divebook-v878/g, 'divebook-v877'), {
          headers: { 'content-type': 'application/javascript; charset=utf-8' },
        }))),
    ).then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  if (u.pathname === '/js/app.js') {
    e.respondWith(caches.match('/js/app.js').then((hit) => hit || fetch(e.request)));
  }
});
