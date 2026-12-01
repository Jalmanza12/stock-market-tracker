/* Service worker: network first, cache as fallback.
   Online, every request goes to the network (so the data files are always fresh)
   and the response is saved. Offline, the saved copy is served, so the site still
   opens and shows the last data it loaded. */
const CACHE = "smt-v3";
const SHELL = [
  "./", "index.html", "browse.html", "trends.html", "styles.css",
  "common.js", "app.js", "browse.js", "trends.js", "analytics.js",
  "vendor/chart.umd.min.js", "manifest.json", "icons/icon-192.png", "icons/icon-512.png",
  "data/history.csv", "data/status.json", "data/news.json",
];

self.addEventListener("install", event => {
  // cache each file on its own so one missing file (e.g. no news yet) cannot block install
  event.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => null))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: true }).then(hit =>
          hit || (req.mode === "navigate" ? caches.match("index.html") : Response.error())
        )
      )
  );
});
