const CACHE_NAME = "atlas-challenge-v2";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-512-maskable.png"
];

const EXTERNAL_ASSETS = [
  "https://cdn.jsdelivr.net/npm/d3@7",
  "https://cdn.jsdelivr.net/npm/topojson-client@3",
  "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL);
    // Best-effort pre-cache: installation should still succeed if a CDN is unavailable.
    await Promise.all(EXTERNAL_ASSETS.map(async (url) => {
      try {
        const response = await fetch(url, { mode: "cors" });
        if (response.ok) await cache.put(url, response.clone());
      } catch (_) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const isAppAsset = url.origin === self.location.origin;
  const isKnownCdn = url.hostname === "cdn.jsdelivr.net";

  if (!isAppAsset && !isKnownCdn) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request, { ignoreSearch: false });
    if (cached) {
      // Refresh cached CDN resources in the background when online.
      if (isKnownCdn) {
        fetch(request).then((response) => {
          if (response.ok) cache.put(request, response.clone());
        }).catch(() => {});
      }
      return cached;
    }

    try {
      const response = await fetch(request);
      if (response.ok && (isAppAsset || isKnownCdn)) {
        await cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      if (request.mode === "navigate") {
        const fallback = await cache.match("./index.html");
        if (fallback) return fallback;
      }
      throw error;
    }
  })());
});
