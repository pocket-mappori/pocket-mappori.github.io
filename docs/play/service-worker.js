importScripts('./portrait-cache-worker.js?build=full-180-20270101-rc281');
const CACHE_PREFIX = "pocket-mappori-public-";
const CACHE_NAME = CACHE_PREFIX + "180-20270101-rc281";
const SCOPE_URL = new URL(self.registration.scope);
const ASSET_PATH = new URL("./assets/full-180-20270101-rc281/", SCOPE_URL).pathname;
const CDN_PATH = new URL("https://fastly.jsdelivr.net/gh/pocket-mappori/pocket-mappori.github.io@fccbb0e15c8d6445ba31f29939094ce6a9619544/docs/play/assets/full-180-20270101-rc281/");
const PROGRESS_MESSAGE = "pocket-startup-download-v1";
const STARTUP_FILES = new Set(["index-CT63Bir-.js", "primarySave-BraYra95.js", "trace-wPmgtU09.js", "emergencySlot-DwRscXSW.js", "application-BqUE4sEs.js", "webTradeJournal-BFWSoRRQ.js", "automaticSaveBackups-bd-uYCQ5.js", "application-DuQGodQs.css"]);
const PREVIOUS_CACHE = CACHE_PREFIX + "17910-20261225-rc271";
const PREVIOUS_SITE = new URL("./assets/full-17910-20261225-rc271/", SCOPE_URL);
const PREVIOUS_CDN = new URL("https://fastly.jsdelivr.net/gh/pocket-mappori/pocket-mappori.github.io@3c5d53e118e072c608eff19e17f63ec3d7769ff1/docs/play/assets/full-17910-20261225-rc271/");
importScripts("./assets/full-180-20270101-rc281/upgrade-map.js");

// Read only from an already installed previous release. A first visit goes straight to the full asset.
async function fromPrevious(request, monitor) {
  const url = new URL(request.url);
  const name = url.pathname.split("/").pop();
  const row = self.assetUpgrade[name];
  if (!row || !self.crypto?.subtle || !await caches.has(PREVIOUS_CACHE)) return;
  const previous = await caches.open(PREVIOUS_CACHE);
  const old = await previous.match(new URL(row.source, PREVIOUS_SITE))
    || await previous.match(new URL(row.source, PREVIOUS_CDN));
  if (!old?.ok) return;

  const original = new Uint8Array(await old.arrayBuffer());
  let output = original;
  const report = await monitor;
  if (row.patch) {
    const controller = new AbortController();
    let watchdog;
    const reset = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => controller.abort(), 6000);
    };
    reset();
    let parts;
    try {
      const response = await fetch(new URL(ASSET_PATH + row.patch, SCOPE_URL), {signal: controller.signal, credentials:"omit"});
      if (!response.ok) return;
      const reader = response.body.getReader(), decoder = new TextDecoder();
      let json = "", bytes = 0;
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > row.size * 2) { controller.abort(); return; }
        reset();
        report?.(Math.min(bytes, row.size - 1), false);
        json += decoder.decode(value, {stream:true});
      }
      parts = JSON.parse(json + decoder.decode());
    } finally { clearTimeout(watchdog); }
    output = new Uint8Array(row.size);
    let at = 0;
    for (const part of parts) {
      if (typeof part === "string") {
        const literal = atob(part);
        if (at + literal.length > row.size) return;
        for (let i = 0; i < literal.length; i++) output[at++] = literal.charCodeAt(i);
      } else {
        const [start,length] = part;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 || length <= 0 ||
            start + length > original.length || at + length > row.size) return;
        output.set(original.subarray(start,start + length),at);
        at += length;
      }
    }
    if (at !== row.size) return;
  }
  if (output.byteLength !== row.size) return;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",output));
  const hex = Array.from(digest, b => b.toString(16).padStart(2,"0")).join("");
  if (hex !== row.sha256) return;
  report?.(row.size, true);
  return new Response(output, {headers: {
    "Content-Type":name.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8",
    "Access-Control-Allow-Origin":"*",
    "Cache-Control":"public, max-age=31536000, immutable",
  }});
}

const ENTRY_PATHS = new Set(
  ["./", "./index.html", "./compat.html"].map((path) => new URL(path, SCOPE_URL).pathname),
);

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys().catch(() => []);
    await Promise.all(
      keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME && key !== PREVIOUS_CACHE)
        .map((key) => caches.delete(key).catch(() => {})),
    );
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === PROGRESS_MESSAGE) event.source?.postMessage(PROGRESS_MESSAGE);
  if (event.data === CACHE_NAME) event.source?.postMessage(CACHE_NAME);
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
  const upgraded = cache && await fromPrevious(request, monitor).catch(() => null);
  if (upgraded) return {response:upgraded, background:cache.put(request,upgraded.clone()).catch(() => {})};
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
