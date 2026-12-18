// Gör appen installerbar och användbar utan nät. Svarar från cachen direkt
// och hämtar ny version i bakgrunden till nästa start.
const CACHE = 'stamt-v1';
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Caprasimo&family=Familjen+Grotesk:wght@400..700&display=swap';
const SHELL = [
  './', 'style.css', 'app.js', 'pitch.js', 'manifest.webmanifest',
  'icons/icon-32.png', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

async function cacheFonts(cache) {
  const res = await fetch(FONT_CSS);
  const css = await res.clone().text();
  await cache.put(FONT_CSS, res);
  const urls = [...css.matchAll(/url\((https:[^)]+)\)/g)].map((m) => m[1]);
  await cache.addAll([...new Set(urls)]);
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })));
    await cacheFonts(cache).catch(() => {}); // typsnitten får aldrig stoppa installationen
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('stamt-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const ours = url.origin === location.origin;
  const font = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (e.request.method !== 'GET' || !(ours || font)) return;

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request, { ignoreSearch: ours, ignoreVary: true });
    if (hit && font) return hit;
    const fresh = fetch(e.request).then(async (res) => {
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    });
    if (!hit) return fresh;
    e.waitUntil(fresh.catch(() => {}));
    return hit;
  })());
});
