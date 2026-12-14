/* Hoard service worker (built to dist/sw.js by vite.config.ts, which fills in CACHE and PRECACHE).
   Precaches the app shell so Hoard opens offline. Never caches Netting API answers (/api/): the client's own cache
   (H2) does that. Nothing here talks to any origin but the page's own. */
"use strict";

const CACHE = "__HOARD_CACHE__";
const PRECACHE = /* __HOARD_PRECACHE__ */ [];
const SCOPE = new URL(self.registration.scope);

const isApi = (url) => url.pathname.startsWith("/api/") || url.pathname.startsWith("/__fake/");
/** H13: Distill's web build is its own app on this origin; never answer it from Hoard's cache or shell. */
const isDistill = (url) => url.pathname.startsWith("/hoard/distill/");

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((p) => new URL(p, SCOPE).toString())))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("hoard-shell-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== SCOPE.origin || isApi(url) || isDistill(url) || !url.pathname.startsWith(SCOPE.pathname)) return;

  if (req.mode === "navigate") {
    // Network first for the page, so a new build shows at once; the cached shell when offline.
    event.respondWith(fetch(req).catch(() => caches.match(SCOPE.toString()).then((r) => r || Response.error())));
    return;
  }
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
