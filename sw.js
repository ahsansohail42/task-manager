/* Keeps a copy of the app so it opens with no internet. Online, the newest version is used. */
const CACHE = 'mytasks-app';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const old = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request.url, { cache: 'no-cache' }).then(async r => { if (r.ok) await c.put(u.origin + u.pathname, r.clone()); return r; });
    if (!old) return net;
    net.catch(() => {});
    return Promise.race([net.then(r => r.ok ? r : old).catch(() => old), new Promise(z => setTimeout(z, 2500, old))]);
  })());
});
