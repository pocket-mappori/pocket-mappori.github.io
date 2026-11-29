const CACHE_PREFIX = "pocket-mappori-public-";
const CACHE_NAME = CACHE_PREFIX + "1780-20261129d-full";
const SCOPE_URL = new URL(self.registration.scope);
const ASSET_PATH = new URL("./assets/full-1780-20261129d/", SCOPE_URL).pathname;
const CDN_PATH = new URL("https://cdn.jsdelivr.net/gh/pocket-mappori/pocket-mappori.github.io@dbce6bcfb42b574685369c0926a89376a67b6c39/docs/play/assets/full-1780-20261129d/");
const PROGRESS_MESSAGE = "pocket-startup-download-v1";
const STARTUP_FILES = new Set([
  "index-DH-MiN9X.js",
  "trace-Dc9cp0Fl.js",
  "application-Dc_zr5K4.js",
  "giftDevice-C4ZUgPoF.js",
  "application-DCaJa8I4.css",
]);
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

self.addEventListener("message", (event) => {
  if (event.data === PROGRESS_MESSAGE) event.source?.postMessage(PROGRESS_MESSAGE);
});

async function reportDownload(response, report) {
  const reader = response.body?.getReader();
  if (!reader) return;
  let loaded = 0;
  let reportedAt = -Infinity;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        report(loaded, false);
        return;
      }
      loaded += value.byteLength;
      const now = performance.now();
      if (now - reportedAt >= 160) {
        report(loaded, false);
        reportedAt = now;
      }
    }
  } catch {
    // The browser's own resource request handles network failures.
  } finally {
    reader.releaseLock();
  }
}

async function assetResponse(request, monitor) {
  const cache = await caches.open(CACHE_NAME).catch(() => null);
  const cached = await cache?.match(request).catch(() => null);
  if (cached) {
    const background = monitor?.then(report => report?.(0, true));
    return { response: cached, background };
  }
  const response = await fetch(request);
  if (!response.ok) return { response };

  const forProgress = monitor && response.body && response.clone();
  const background = Promise.all([
    cache?.put(request, response.clone()).catch(() => {}),
    monitor?.then(report => {
      if (forProgress && report) return reportDownload(forProgress, report);
      if (forProgress) return forProgress.body.cancel();
    }),
  ]);
  return { response, background };
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const fromSite = url.origin === SCOPE_URL.origin;
  if (fromSite && request.mode === "navigate" && ENTRY_PATHS.has(url.pathname)) {
    event.respondWith(fetch(request, { cache: "no-cache" }));
    return;
  }
  const fromCdn = request.mode === "cors" && url.origin === CDN_PATH.origin
    && url.pathname.startsWith(CDN_PATH.pathname);
  if (!fromCdn && !(fromSite && url.pathname.startsWith(ASSET_PATH))) return;
  if (!/\.(js|css)$/.test(url.pathname)) return;

  const file = url.pathname.split("/").at(-1);
  const monitor = STARTUP_FILES.has(file) && event.clientId
    ? self.clients.get(event.clientId).then(client => client && ((loaded, cached) => {
        client.postMessage({ type: PROGRESS_MESSAGE, url: url.href, loaded, cached });
      })).catch(() => null)
    : null;
  const task = assetResponse(request, monitor);
  event.respondWith(task.then(({ response }) => response));
  event.waitUntil(task.then(({ background }) => background).catch(() => {}));
});
