// Offline shell. The app, the OCR engine and its model all cache on install so
// a boat with no signal behaves exactly like the office.
const VERSION = 'divebook-v877';
const ASSETS = [
  './',
  'index.html',
  'app.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/db.js',
  'js/clock.js',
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

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      // Only this app's own caches. Another app on the same origin keeps its own.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('divebook-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// A tap on «حدّث» asks the waiting worker to take over at once instead of on the
// next open. Without this a phone could sit on a finished download until he
// closed the app, which is the thing that made updates feel like they never
// arrived.
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // sync server goes straight to the network
  // The page itself is asked for from the network first. Cache-first on the HTML
  // is what let a phone keep yesterday's shell for ever: it was online, it had a
  // new build available, and it still opened the copy in its cache every time.
  // Offline it falls back to the cached shell, so a boat with no signal is
  // unchanged.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put('index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('index.html', { ignoreSearch: true })),
    );
    return;
  }
  // The service worker's own script is never answered from the cache: the update
  // probe has to reach the server, and a cached sw.js made the served version
  // always match the one on the phone, so the «newer version is ready» bar could
  // never appear.
  if (url.pathname.endsWith('/sw.js')) return;
  // The build stamp is asked for from the network first, with the HTTP cache
  // stepped over, and answered from this app's cache only when the network is
  // not there. It used to be left to the browser entirely, and that is what
  // stopped the app opening on a boat the morning after a deploy: app.js imports
  // this file, the import failed with no signal, and the whole app never got
  // past «جارٍ التحميل…». A stamp on the phone is old, not wrong — the screen
  // that reads it is the one that decides what to do about it.
  if (url.pathname.endsWith('/js/version.js')) {
    e.respondWith(
      fetch(new Request(req.url, { cache: 'no-store', credentials: 'same-origin' }))
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('js/version.js', { ignoreSearch: true }))),
    );
    return;
  }
  // The app's own scripts and styles are asked for from the network first, for
  // the same reason the page is. Cache-first here is what produced a mixture: a
  // new shell and a new number came down while the old worker kept answering
  // licence.js out of yesterday's cache, and a screen could lose its fields
  // between two looks on the same version number. Offline is unchanged: no
  // network means the cached copy answers, which is what a boat with no signal
  // needs.
  if (/\.(js|css)$/.test(url.pathname) || url.pathname.includes('/js/')) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))),
    );
    return;
  }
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
        // Never answer for the network with the shell. A page that asked for a
        // file and got yesterday's HTML back reads as a server that answered
        // nonsense, and a POST that got one reads as an empty 200 — the app then
        // says the server is unreachable while it is answering every other call.
        // The shell answers a navigation and nothing else; anything else that
        // fails fails as a network error, which is the truth.
        .catch(() => (req.mode === 'navigate' ? caches.match('index.html') : Response.error()));
    }),
  );
});
