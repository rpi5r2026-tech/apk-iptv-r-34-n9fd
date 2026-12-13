// R-34 Service Worker: الشبكة أولاً للملفات المحلية (لتصل التحديثات) ثم الكاش عند انقطاع الإنترنت
const CACHE = 'r34-shell-v3';
const SHELL = ['./', 'index.html', 'manifest.json', 'css/styles.css', 'css/extra.css', 'css/fonts.css',
  'js/vault.js', 'js/settings.js', 'js/net.js', 'js/search.js', 'js/parser.js', 'js/player.js', 'js/tv.js', 'js/app.js', 'assets/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/proxy')) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request))
  );
});
