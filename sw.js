// Offline shell. The app, the OCR engine and its model all cache on install so
// a boat with no signal behaves exactly like the office.
const VERSION = 'divebook-v222';
const ASSETS = [
  './',
  'index.html',
  'app.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/db.js',
  'js/ui.js',
  'js/mrz.js',
  'js/mrz-parse.js',
  'js/sync.js',
  'js/print.js',
  'js/qr.js',
  'js/iso.js',
  'js/countries.js',
  'js/seed-hotels.js',
  'js/seed-boats.js',
  'js/xlsx.js',
  'js/config.js',
  'js/lang.js',
  'js/licence.js',
  'js/licence-core.js',
  'js/version.js',
  'vendor/tesseract.min.js',
  'vendor/qrcode.js',
  'vendor/jsqr.js',
  'vendor/tesseract/worker.min.js',
  'vendor/tesseract/tesseract-core-simd-lstm.wasm.js',
  'vendor/tesseract/tesseract-core-lstm.wasm.js',
  'vendor/model/mrz.traineddata.gz',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];

// Every precache entry comes from the network, never from the HTTP cache.
// Without this, a first install right after a deploy can copy the previous
// version out of the browser's HTTP cache into the new cache, and that stale
// copy then survives every reload. 'reload' forces a revalidation with the
// host, so the bytes that land in the cache are the ones the server has now.
function freshFetch(url) {
  return fetch(new Request(new URL(url, self.location.href).href, {
    cache: 'reload',
    credentials: 'same-origin',
  }));
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => Promise.all(ASSETS.map((url) =>
        freshFetch(url).then((res) => {
          if (!res || !res.ok) {
            throw new Error('precache failed: ' + url + ' (' + (res && res.status) + ')');
          }
          return c.put(url, res);
        })
      )))
      .then(() => self.skipWaiting()),
  );
});

// --- the manager's notifications -----------------------------------------
// A booking or a cancellation reaches this phone with the app closed. The sync
// server sends the push; this shows it and opens the ticket it names when it is
// tapped. Nothing else on the phone is touched.
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch (err) {
    d = { body: e.data ? e.data.text() : '' };
  }
  const title = d.title || 'DiveDesk';
  const body = d.body || '';
  e.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: d.tag || 'divebook',
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      dir: 'rtl',
      lang: 'ar',
      data: { url: d.url || './' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of all) {
        if (c.url.startsWith(self.location.origin) && 'focus' in c) {
          if ('navigate' in c) await c.navigate(url).catch(() => {});
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      // Only this app's own caches. Another app on the same origin keeps its own.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('divebook-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // sync server goes straight to the network
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match('index.html'));
    }),
  );
});
