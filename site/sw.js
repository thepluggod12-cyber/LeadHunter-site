const CACHE_PREFIX = "leadhunter-";
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const APP_BASE_PATH = new URL(self.registration.scope).pathname.replace(/\/$/, "");
const appPath = (path) => `${APP_BASE_PATH}${path}`;
const APP_ROOT = appPath("/");
const APP_SHELL = [
  APP_ROOT,
  appPath("/manifest.webmanifest"),
  appPath("/icons/icon-192.png"),
  appPath("/icons/icon-512.png"),
  appPath("/icons/icon-maskable-512.png"),
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(APP_SHELL.slice(1));
      const response = await fetch(APP_ROOT);
      if (!response.ok) throw new Error("Could not cache the LeadHunter app shell.");
      await cache.put(APP_ROOT, response.clone());

      const html = await response.text();
      const buildAssets = [...html.matchAll(/(?:src|href)="([^"]*\/_next\/static\/[^"]+)"/g)]
        .map((match) => new URL(match[1], self.location.origin).href)
        .filter((asset) => new URL(asset).pathname.startsWith(`${APP_BASE_PATH}/_next/static/`));
      if (buildAssets.length > 0) await cache.addAll(buildAssets);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .catch(async () => (await caches.match(APP_ROOT)) || Response.error()),
    );
    return;
  }

  const isAppAsset =
    url.pathname.startsWith(`${APP_BASE_PATH}/_next/static/`) ||
    url.pathname.startsWith(`${APP_BASE_PATH}/icons/`) ||
    url.pathname === appPath("/manifest.webmanifest");
  if (!isAppAsset) return;

  event.respondWith(
    fetch(request)
      .then(async (response) => {
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
        return response;
      })
      .catch(async () => (await caches.match(request)) || Response.error()),
  );
});
