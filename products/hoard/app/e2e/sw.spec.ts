import { expect, test } from "@playwright/test";
import { openApp, tid } from "./helpers";
import { openPaired } from "./helpers/pair";

// H1 ticket Build 5 / run rule: the service worker precaches the shell, never caches /api/ or /__fake/, and the shell opens offline.

const cachedUrls = (page: import("@playwright/test").Page) =>
  page.evaluate(async () => {
    const out: string[] = [];
    for (const name of await caches.keys()) {
      const c = await caches.open(name);
      for (const r of await c.keys()) out.push(r.url);
    }
    return out;
  });

test("service worker precaches the shell, never /api/ or /__fake/, and the shell opens offline", async ({ page, context, baseURL }) => {
  await openPaired(page); // H3: pair first
  // Wait for the worker to take control of this page (skipWaiting + clients.claim).
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((res) => navigator.serviceWorker.addEventListener("controllerchange", () => res(), { once: true }));
    }
  });
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  // Shell is in Cache Storage: the page, the main JS and CSS bundles, and the manifest.
  const html = await page.content();
  const js = /src="(\/hoard\/assets\/[^"]+\.js)"/.exec(html)?.[1];
  const css = /href="(\/hoard\/assets\/[^"]+\.css)"/.exec(html)?.[1];
  expect(js, "main JS bundle in index.html").toBeTruthy();
  expect(css, "main CSS bundle in index.html").toBeTruthy();
  const origin = new URL(baseURL!).origin;
  const urls = await cachedUrls(page);
  const has = (p: string) => urls.some((u) => u === origin + p);
  expect(urls.some((u) => u === `${origin}/hoard/` || u === `${origin}/hoard/index.html`), "index.html cached").toBe(true);
  expect(has(js!), "main JS cached").toBe(true);
  expect(has(css!), "main CSS cached").toBe(true);
  expect(has("/hoard/manifest.webmanifest"), "manifest cached").toBe(true);

  // API and fake-control requests, made from the controlled page, never land in Cache Storage.
  const health = await page.evaluate(async () => (await fetch("/api/v1/health")).status);
  expect(health).toBe(200);
  await page.evaluate(() => fetch("/__fake/state").catch(() => null));
  await page.waitForTimeout(300);
  const after = await cachedUrls(page);
  expect(after.filter((u) => /\/api\/|\/__fake\//.test(u)), "cache entries for /api/ or /__fake/").toEqual([]);

  // Offline reload: the shell still renders.
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(tid(page, "mobile-header")).toBeVisible();
    await expect(tid(page, "tab-bar")).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test("service-worker requests are visible to context.on('request') (allowlist coverage)", async ({ page, context, baseURL }) => {
  const swReqs: string[] = [];
  context.on("request", (r) => {
    if (r.serviceWorker()) swReqs.push(r.url());
  });
  await openApp(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(500);
  expect(swReqs.length, "Chromium reports SW network requests to context.on(request)").toBeGreaterThan(0);
  const origin = new URL(baseURL!).origin;
  expect(swReqs.filter((u) => new URL(u).origin !== origin)).toEqual([]);
});
