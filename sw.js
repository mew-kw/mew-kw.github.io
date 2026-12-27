// Keeps the program's own files on the device, so it opens without a network. No readings are kept here (Firestore and
// localStorage keep those). The site's files come from the network first, so an update shows at once; the copy is used
// when there is no network or no answer in 5 seconds. The Firebase library and the fonts never change at their address.
const NAME = "reading-shell-1";
const FIXED = u => (u.hostname === "www.gstatic.com" && u.pathname.startsWith("/firebasejs/")) || u.hostname === "fonts.gstatic.com" || u.hostname === "fonts.googleapis.com";
const HOME = new URL("./", self.location).href;
const isHome = u => u.href.split(/[?#]/)[0] === HOME || u.href.split(/[?#]/)[0] === HOME + "index.html";
const keyOf = u => isHome(u) ? HOME : u.href;
const mine = u => u.origin === self.location.origin && !/version\.txt$/.test(u.pathname) && !/(backup|restore)\.html$/.test(u.pathname);
const wait = ms => new Promise(r => setTimeout(r, ms));

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", ev => ev.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("reading-shell") && k !== NAME) await caches.delete(k);
  await self.clients.claim();
})()));

// the page's list of the files it uses: the ones not kept yet are fetched, older versions of the same file are dropped
self.addEventListener("message", ev => {
  if (!ev.data || !Array.isArray(ev.data.keep)) return;
  ev.waitUntil((async () => {
    const c = await caches.open(NAME), urls = ev.data.keep.map(x => new URL(x)).filter(u => FIXED(u) || mine(u));
    await Promise.all(urls.map(async u => {
      if (await c.match(keyOf(u))) return;
      try { const r = await fetch(u.href); if (r.ok) await c.put(keyOf(u), r); } catch (e) {}
    }));
    for (const q of await c.keys()) {
      const u = new URL(q.url);
      if (mine(u) && u.search && urls.some(x => x.origin + x.pathname === u.origin + u.pathname) && !urls.some(x => x.href === u.href)) await c.delete(q);
    }
  })());
});

async function netFirst(ev, u){
  const c = await caches.open(NAME), key = keyOf(u);
  const net = fetch(ev.request).then(async r => { if (r.ok && !r.redirected) await c.put(key, r.clone()); return r; });
  ev.waitUntil(net.catch(() => {}));
  const first = await Promise.race([net.catch(() => null), wait(5000).then(() => null)]);
  if (first && first.status < 500) return first;
  return (await c.match(key)) || net;
}
async function keptFirst(req){
  const c = await caches.open(NAME), had = await c.match(req.url); if (had) return had;
  const r = await fetch(req); if (r.ok) await c.put(req.url, r.clone()); return r;
}
self.addEventListener("fetch", ev => {
  if (ev.request.method !== "GET") return;
  const u = new URL(ev.request.url);
  if (FIXED(u)) ev.respondWith(keptFirst(ev.request));
  else if (mine(u)) ev.respondWith(netFirst(ev, u));
});
