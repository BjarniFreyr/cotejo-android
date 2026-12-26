// The program, kept in the tablet. The books and the highlights are elsewhere (`store.ts`), and nothing here touches them.
const PREFIX = 'stacks-leitor-';
const CACHE = `${PREFIX}__VERSION__`;
const FILES = ['./', './manifest.webmanifest', './manifest.en.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable.png'];
const fill = async () => (await caches.open(CACHE)).addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));

self.addEventListener('install', (e) => e.waitUntil(fill()));
// A new version waits until the user asks for it: a page being read is not changed under them.
self.addEventListener('message', (e) => { if (e.data === 'apply') self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // Other programs at this address have caches too: only the old ones of this program go.
  for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const page = e.request.mode === 'navigate' && /\/(index\.html)?$/.test(new URL(e.request.url).pathname);
    const wanted = page ? './' : e.request;
    const kept = await (await caches.open(CACHE)).match(wanted);
    if (kept) return kept;
    if (page) e.waitUntil(fill().catch(() => {})); // another program emptied the cache: it is filled again
    return fetch(e.request);
  })());
});
