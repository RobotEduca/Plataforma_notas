const CACHE_NAME = 'ensdp-pwa-v7';
const SHELL_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png'
];
const CDN_URLS = [
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'
];

self.addEventListener('install', function(event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return cache.addAll(SHELL_URLS).then(function() {
        return Promise.all(CDN_URLS.map(function(u) {
          return fetch(u).then(function(resp) {
            if (resp && resp.ok) return cache.put(u, resp);
          }).catch(function() {});
        }));
      });
    }).then(function() {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys().then(function(keys) {
      return Promise.all(keys.map(function(k) {
        if (k !== CACHE_NAME) return caches.delete(k);
      }));
    }).then(function() {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function(event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url = req.url || '';
  // No interceptar llamadas al servidor de Google Apps Script (las maneja OfflineEngine.js)
  if (url.indexOf('script.google.com') !== -1 || url.indexOf('script.googleusercontent.com') !== -1) {
    return;
  }

  // Navegación principal: Cache-first con actualización en segundo plano o fallback offline a ./index.html
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function(netResp) {
        if (netResp && netResp.ok) {
          var clone = netResp.clone();
          caches.open(CACHE_NAME).then(function(c) { c.put('./index.html', clone); });
        }
        return netResp;
      }).catch(function() {
        return caches.match('./index.html').then(function(m) { return m || caches.match('./'); });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(function(cached) {
      if (cached) return cached;
      return fetch(req).then(function(netResp) {
        if (netResp && netResp.ok && (url.indexOf(self.location.origin) === 0 || url.indexOf('cdnjs.cloudflare.com') !== -1)) {
          var copy = netResp.clone();
          caches.open(CACHE_NAME).then(function(c) { c.put(req, copy); });
        }
        return netResp;
      }).catch(function() {
        var acc = (req.headers && req.headers.get) ? (req.headers.get('accept') || '') : '';
        if (req.destination === 'document' || acc.indexOf('text/html') !== -1) {
          return caches.match('./index.html');
        }
        return new Response('', { status: 503, statusText: 'Offline' });
      });
    })
  );
});
