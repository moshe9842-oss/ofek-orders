/* Service Worker for הזמנות שבועיות - אופק
 * כל שמות המטמון מתחילים ב-ofek-orders- .
 * האתר moshe9842-oss.github.io משותף עם אפליקציות אחרות (למשל קרדקס התרופות),
 * ולכן ה-worker הזה מוחק רק מטמונים שמתחילים בקידומת שלו.
 * נשמרים רק קבצי ממשק סטטיים. לא נשמרות בקשות POST, תשובות מהשרת, בקשות התחברות או נתוני הזמנות.
 */
var CACHE_PREFIX = 'ofek-orders-';
var SHELL_CACHE = CACHE_PREFIX + 'shell-v5';
var SHELL_FILES = [
  './', './index.html', './styles.css', './app.js', './mock.js', './pdf.js', './config.js',
  './premium.css', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png',
  './favicon-32.png', './favicon.ico',
  './logos/ofek.png', './logos/lotem.png', './logos/gefen.png', './logos/elisha.png',
  './fonts/david-libre-hebrew-400-normal.woff2', './fonts/david-libre-hebrew-500-normal.woff2',
  './fonts/david-libre-hebrew-700-normal.woff2', './fonts/david-libre-latin-400-normal.woff2',
  './fonts/david-libre-latin-500-normal.woff2', './fonts/david-libre-latin-700-normal.woff2'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(function (cache) { return cache.addAll(SHELL_FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) {
          return k.indexOf(CACHE_PREFIX) === 0 && k !== SHELL_CACHE;
        }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // רק קבצים בתוך התיקייה של האפליקציה
  if (url.pathname.indexOf(new URL('./', self.location.href).pathname) !== 0) return;
  // קבצי ממשק: מהמטמון מיד, ורענון ברקע. ניווט: רשת קודם.
  if (req.mode !== 'navigate') {
    event.respondWith(
      caches.match(req, { ignoreSearch: false }).then(function (hit) {
        var net = fetch(req).then(function (resp) {
          if (resp && resp.ok && resp.type === 'basic') {
            var copy = resp.clone();
            caches.open(SHELL_CACHE).then(function (cache) { cache.put(req, copy).catch(function () {}); }).catch(function () {});
          }
          return resp;
        });
        if (hit) { net.catch(function () {}); return hit; }
        return net.catch(function () { return caches.match(req, { ignoreSearch: true }); });
      })
    );
    return;
  }
  event.respondWith(
    fetch(req).then(function (resp) {
      if (resp && resp.ok && resp.type === 'basic') {
        var copy = resp.clone();
        caches.open(SHELL_CACHE).then(function (cache) { cache.put(req, copy).catch(function () {}); }).catch(function () {});
      }
      return resp;
    }).catch(function () { return caches.match(req, { ignoreSearch: true }); })
  );
});
