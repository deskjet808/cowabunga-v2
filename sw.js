// Cowabunga service worker: keeps the app opening instantly and offline.
// The shell is network-first, so a new deploy is picked up on the next open and there is no
// version number to remember to bump. Forecast data is cached by the app itself.
// One saved copy per address (the live app and a preview share deskjet808.github.io, so they must not
// clear each other's). Once this replaces the old app, the old 'dawnie-vN' copies there are cleared too.
const SCOPE = new URL(self.registration.scope).pathname;
const CACHE = 'cowabunga:' + SCOPE;
const OLD_APP = SCOPE === '/surf-forecast/' ? /^dawnie-v\d+$/ : null;
const SHELL = ['./', 'index.html', 'styles.css', 'config.js', 'engine.js', 'guides.js', 'data.js', 'app.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
const NET_TIMEOUT = 3000; // weak beach signal: use the saved shell after 3 s

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k === 'cowabunga' || (OLD_APP && OLD_APP.test(k))).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;            // live data goes straight to the network
  if (url.pathname.includes('/data/')) return;            // data files are always fresh from the network (the app handles failure)
  e.respondWith((async () => {
    const cached = caches.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request, { cache: 'no-cache' }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    });
    const timeout = new Promise((r) => setTimeout(r, NET_TIMEOUT));
    try {
      const first = await Promise.race([net, timeout]);
      if (first) return first;
      return (await cached) || (await net);
    } catch {
      return (await cached) || Response.error();
    }
  })());
});
