// Offline support. Answers from the phone's copy at once, then refreshes that copy in the
// background, so a change pushed to the repo shows the second time the app is opened.
const CACHE = 'workouts-v1';
const SHELL = ['./', 'style.css', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'programs/index.json', 'addons/core.json', 'demos/demos.json'];

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
  const ids = await (await c.match('programs/index.json')).json();
  await c.addAll(ids.map(id => new Request(`programs/${id}.json`, { cache: 'reload' })));
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('workouts-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// Once the app is up, it asks for the exercise pictures that are not here yet, so they work offline too.
self.addEventListener('message', e => {
  if (e.data === 'demos') e.waitUntil((async () => {
    const c = await caches.open(CACHE), { items } = await (await c.match('demos/demos.json')).json();
    for (const u of new Set(Object.values(items).filter(d => d.pic).map(d => `demos/${d.pic}.webp`))) if (!await c.match(u)) await c.add(u);
  })().catch(() => {}));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  const key = e.request.mode === 'navigate' ? './' : url.href.split('?')[0];
  const fresh = (async () => {
    const r = await fetch(url.href, { cache: 'no-cache' });
    if (r.ok) await (await caches.open(CACHE)).put(key, r.clone());
    return r;
  })();
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith((async () => (await (await caches.open(CACHE)).match(key)) || fresh)());
});
