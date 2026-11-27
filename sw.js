// Service worker: gör att spelet kan startas offline. "Nätverk först": man får alltid senaste versionen när man är
// online, och den senast sparade kopian när man inte är det. Firebase och andra domäner rörs inte.
const CACHE = "wc-v2";
const SHELL = [
  "./", "index.html", "manifest.webmanifest", "css/style.css", "js/game.js", "js/cloud.js", "js/firebase-config.js",
  "data/world.js", "data/usa.js", "data/landskap.js", "data/se_cities.js", "vendor/maplibre-gl.js", "vendor/maplibre-gl.css", "icons/icon-192.png", "icons/icon-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  if (new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match("index.html"))),
  );
});
