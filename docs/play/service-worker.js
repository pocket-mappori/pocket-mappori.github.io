const CACHE_PREFIX = "pocket-mappori-public-";
const CACHE_NAME = CACHE_PREFIX + "1780-20261129c-full";
const SCOPE_URL = new URL(self.registration.scope);
const ASSET_PATH = new URL("./assets/full-1780-20261129c/", SCOPE_URL).pathname;
const ENTRY_PATHS = new Set(
  ["./", "./index.html", "./compat.html"].map((path) => new URL(path, SCOPE_URL).pathname),
);

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys().catch(() => []);
    await Promise.all(
      keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key).catch(() => {})),
    );
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== SCOPE_URL.origin) return;
  if (request.mode === "navigate" && ENTRY_PATHS.has(url.pathname)) {
    event.respondWith(fetch(request, { cache: "no-cache" }));
    return;
  }
  if (!url.pathname.startsWith(ASSET_PATH) || !/\.(js|css)$/.test(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME).catch(() => null);
    const cached = await cache?.match(request).catch(() => null);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && cache) await cache.put(request, response.clone()).catch(() => {});
    return response;
  })());
});
