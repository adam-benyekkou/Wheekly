/* Wheekly service worker — app shell offline after the first visit.
   Bump CACHE_VERSION when shipping changes to any cached file. */
const CACHE_VERSION = 'wheekly-v1.6.93';
const RUNTIME_CACHE = 'wheekly-runtime-v1';
const APP_SHELL = [
  './',
  './index.html',
  './offline.html',
  './app.css',
  './manifest.webmanifest',
  './js/main.js',
  './js/palettes.js',
  './js/theme-boot.js',
  './js/lang-boot.js',
  './js/theme.js',
  './js/prefs.js',
  './js/install.js',
  './js/db.js',
  './js/model.js',
  './js/notify.js',
  './js/ui.js',
  './js/avatar.js',
  './js/bloburls.js',
  './js/text.js',
  './js/empty-state.js',
  './js/i18n/index.js',
  './js/i18n/dict.js',
  './js/version.js',
  './js/update.js',
  './js/forms.js',
  './js/actions.js',
  './js/backup.js',
  './js/zip.js',
  './js/package.js',
  './js/pdf.js',
  './js/ics.js',
  './js/views/home.js',
  './js/views/pigs.js',
  './js/views/pig.js',
  './js/views/weigh.js',
  './js/views/care.js',
  './js/views/vet.js',
  './js/views/photos.js',
  './js/views/settings.js',
  './js/views/onboarding.js',
  './vendor/jspdf.umd.min.js',
  './fonts/nunito-latin.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon.svg',
  './icons/favicon-32.png',
  './icons/favicon-16.png',
];

self.addEventListener('install', (event) => {
  /* `cache: 'reload'` on every shell request: the HTTP cache can still hold
     the previous version for a few minutes after a deploy, and a fresh cache
     filled with old files is worse than no cache at all. */
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' }))))
  );
});

/* No skipWaiting on install: the new worker waits, so a page with a half-filled
   form keeps its old version and its typing. The banner asks the person to tap,
   then sends this message. */
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== CACHE_VERSION && key !== RUNTIME_CACHE).map((key) => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

/* A tapped care reminder opens the Care screen it belongs to, in an existing
   tab when there is one. No new window per reminder: one app, one place. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const where = (event.notification.data && event.notification.data.url) || './#/care';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (!client.url.startsWith(self.registration.scope)) continue;
        if (client.navigate) return client.navigate(where).then((c) => (c || client).focus());
        return client.focus();
      }
      return self.clients.openWindow(where);
    })
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Navigations: network first, fall back to the cached shell. Hash routes never hit the network.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok && url.origin === self.location.origin) {
          const cache = await caches.open(CACHE_VERSION);
          cache.put('./index.html', response.clone());
        }
        return response;
      } catch (err) {
        const cached = await caches.match('./index.html', { ignoreSearch: true })
          || await caches.match('./', { ignoreSearch: true })
          || await caches.match('./offline.html', { ignoreSearch: true });
        return cached || new Response('Wheekly is offline and has not saved the app yet. Open it once with a connection.\nWheekly est hors ligne et n’a pas encore enregistré l’application. Ouvre-la une première fois avec une connexion.', {
          status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    })());
    return;
  }

  // Same-origin assets: cache first, refresh quietly in the background.
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cached = await caches.match(request, { ignoreSearch: true });
      if (cached) {
        fetch(request).then((res) => {
          if (res && res.ok) caches.open(CACHE_VERSION).then((cache) => cache.put(request, res));
        }).catch(() => {});
        return cached;
      }
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cache = await caches.open(CACHE_VERSION);
          cache.put(request, response.clone());
        }
        return response;
      } catch (err) {
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  // Optional cross-origin assets: keep a copy so the second use works offline.
  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response && (response.ok || response.type === 'opaque')) {
        const cache = await caches.open(RUNTIME_CACHE);
        cache.put(request, response.clone());
      }
      return response;
    } catch (err) {
      return new Response('', { status: 504 });
    }
  })());
});
