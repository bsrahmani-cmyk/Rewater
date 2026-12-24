/* REWATER — service worker : met toute l'application en cache pour un usage 100 % hors ligne.
   Incrémenter VERSION à chaque livraison pour renouveler le cache. */
const VERSION = 'rewater-v4';
const ASSETS = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/i18n.js', 'js/config.mock.js', 'js/limits.catalogue.js', 'js/api.js', 'js/simulator.js', 'js/alerts.js', 'js/quality.js', 'js/charts.js', 'js/app.js',
  'assets/logo.png', 'assets/mark.png', 'assets/favicon.png', 'assets/icon-192.png', 'assets/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Cache d'abord (l'app doit s'ouvrir sans réseau), puis réseau pour rafraîchir en arrière-plan.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => {
      const net = fetch(e.request).then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
        return res;
      }).catch(() => hit || caches.match('index.html'));
      return hit || net;
    })
  );
});
