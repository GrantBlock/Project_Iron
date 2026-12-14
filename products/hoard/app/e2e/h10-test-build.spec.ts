import { expect, test, type Page } from "@playwright/test";
import { TABS, gotoTab, tid } from "./helpers";
import { setDistill } from "./helpers/distill";
import { FAKE_TOKEN, openPaired } from "./helpers/pair";
import { addPort, isAllowedOrigin } from "./helpers/ports";

// H10 acceptance (Lydia, written before the code): the TEST BUILD is the production `pnpm build` served by the fake at /hoard/.
// Contract: TEST-CONTRACT.md "H10 test contract". SPEC Acceptance 3, 4, 6, 7; success criteria 8 and 9.

const swReady = (page: Page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((res) => navigator.serviceWorker.addEventListener("controllerchange", () => res(), { once: true }));
    }
  });
type Icon = { src: string; sizes: string; type?: string; purpose?: string };

test.describe("installable in Chromium", () => {
  test("manifest linked and valid: name, start_url in scope, standalone, 192 + 512 PNG icons, maskable 512", async ({ page, request }) => {
    await openPaired(page);
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(href).toBeTruthy();
    const manifestUrl = new URL(href!, page.url()).toString();
    const res = await request.get(manifestUrl);
    expect(res.status()).toBe(200);
    const m = await res.json();
    expect(typeof m.name).toBe("string");
    expect(m.name.length).toBeGreaterThan(0);
    expect(m.display).toBe("standalone");
    const start = new URL(m.start_url, manifestUrl);
    const scope = new URL(m.scope ?? ".", manifestUrl);
    expect(start.origin).toBe(scope.origin);
    expect(start.pathname.startsWith(scope.pathname), `start_url ${start.pathname} within scope ${scope.pathname}`).toBe(true);
    expect(scope.pathname.startsWith("/hoard/")).toBe(true);
    const icons: Icon[] = m.icons;
    for (const n of [192, 512]) {
      const icon = icons.find((i) => i.sizes === `${n}x${n}` && (i.type ?? "image/png") === "image/png");
      expect(icon, `${n}x${n} PNG icon`).toBeTruthy();
      const r = await request.get(new URL(icon!.src, manifestUrl).toString());
      expect(r.status()).toBe(200);
      expect(r.headers()["content-type"]).toMatch(/image\/png/);
      const b = await r.body();
      expect(b.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([n, n]);
    }
    expect(icons.some((i) => i.sizes === "512x512" && /maskable/.test(i.purpose ?? ""))).toBe(true);
  });

  test("service worker registered in scope, controlling, with a fetch handler; page is a secure context on localhost", async ({ page, baseURL }) => {
    await openPaired(page);
    await swReady(page);
    expect(await page.evaluate(() => window.isSecureContext)).toBe(true);
    expect(new URL(baseURL!).hostname).toBe("localhost");
    const info = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      return { scope: reg?.scope ?? null, active: reg?.active?.state ?? null, scriptURL: reg?.active?.scriptURL ?? null, controlled: !!navigator.serviceWorker.controller };
    });
    expect(info.controlled).toBe(true);
    expect(info.active).toBe("activated");
    expect(new URL(info.scope!).pathname.startsWith("/hoard/")).toBe(true);
    const src = await (await page.request.get(info.scriptURL!)).text();
    expect(src, "service worker source has a fetch handler").toMatch(/addEventListener\(\s*["']fetch["']|onfetch\s*=/);
  });

  test("Chromium installability: no manifest or installability errors reported by CDP", async ({ page }) => {
    await openPaired(page);
    await swReady(page);
    const cdp = await page.context().newCDPSession(page);
    const res = (await cdp.send("Page.getInstallabilityErrors" as never)) as { installabilityErrors: { errorId: string }[] };
    await cdp.detach();
    // Playwright contexts are incognito, so Chromium always adds "in-incognito"; every other error id is a real failure.
    expect(res.installabilityErrors.map((e) => e.errorId).filter((id) => id !== "in-incognito")).toEqual([]);
  });
});

test("offline open: paired, visited online, then offline reload shows Home with cached data and 'as of' in under 2 s", async ({ page, context }) => {
  await openPaired(page);
  await expect(tid(page, "screen-home")).toBeVisible();
  await expect(tid(page, "computers-strip")).toBeVisible();
  await expect(page.locator('[data-testid^="computer-chip-"]').first()).toBeVisible();
  await swReady(page);
  await page.waitForTimeout(500); // let the cache fill
  await context.setOffline(true);
  try {
    const t0 = Date.now();
    await page.reload();
    await expect(tid(page, "screen-home")).toBeVisible({ timeout: 2000 });
    const ms = Date.now() - t0;
    expect(ms, `offline open took ${ms} ms`).toBeLessThan(2000);
    await expect(tid(page, "home-offline-banner")).toContainText(/as of/i);
    await expect(page.locator('[data-testid^="computer-chip-"]').first()).toBeVisible();
    const navMs = await page.evaluate(() => performance.getEntriesByType("navigation").map((e) => (e as PerformanceNavigationTiming).duration)[0] ?? 0);
    expect(navMs).toBeLessThan(2000);
  } finally {
    await context.setOffline(false);
  }
});

async function walk(page: Page, onStep?: () => Promise<void>) {
  const step = async () => onStep?.();
  await gotoTab(page, "jolt");
  await expect(tid(page, "screen-jolt")).toBeVisible();
  await step();
  await gotoTab(page, "frag");
  await expect(tid(page, "screen-frag")).toBeVisible();
  await step();
  await gotoTab(page, "ports");
  await expect(tid(page, "screen-ports")).toBeVisible();
  await step();
  await gotoTab(page, "home");
  await tid(page, "action-card").nth(3).click();
  await expect(tid(page, "screen-distill")).toBeVisible();
  await expect(page.frameLocator('[data-testid="distill-frame"]').locator("#distill-marker")).toBeVisible();
  await step();
  await tid(page, "distill-back").click();
  await expect(tid(page, "screen-home")).toBeVisible();
  await tid(page, "avatar-button").click();
  await expect(tid(page, "screen-settings")).toBeVisible();
  await step();
}

test.describe("full walk: pair, Home, Jolt, Frag, Ports, Notes in Distill, Settings", () => {
  test("requests only the fake origin and *.ports.localhost (page and service worker)", async ({ page, context, request, baseURL }) => {
    const seen: string[] = [];
    const rec = (u: string) => {
      if (!/^(data|blob|about):/.test(u)) seen.push(u);
    };
    context.on("request", (r) => rec(r.url()));
    page.on("request", (r) => rec(r.url()));
    await addPort(request, { id: "port-1", label: "[app]", project: "[proj]", showOnPhones: true, status: "up" }).catch(() => null);
    await openPaired(page);
    await setDistill(request, true);
    await walk(page);
    await page.waitForTimeout(500);
    expect(seen.length).toBeGreaterThan(0);
    const foreign = seen.filter((u) => !isAllowedOrigin(new URL(u).origin));
    expect(foreign, `requests outside ${baseURL} and *.ports.localhost`).toEqual([]);
  });

  test("no token string in localStorage, Cache Storage URLs or location.href at any step", async ({ page, request }) => {
    await openPaired(page);
    await setDistill(request, true);
    const check = async () => {
      const snap = await page.evaluate(async () => {
        const ls = JSON.stringify({ ...localStorage });
        const urls: string[] = [];
        for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) urls.push(r.url);
        return { ls, urls, href: location.href };
      });
      expect(snap.ls).not.toContain(FAKE_TOKEN);
      expect(snap.ls.toLowerCase()).not.toMatch(/token|bearer/);
      expect(snap.href).not.toContain(FAKE_TOKEN);
      expect(snap.urls.filter((u) => u.includes(FAKE_TOKEN))).toEqual([]);
    };
    await check();
    await walk(page, check);
  });
});

const VISIBLE_TABS = [...TABS] as const;
async function openTab(page: Page, t: (typeof VISIBLE_TABS)[number]) {
  await gotoTab(page, t);
  await expect(tid(page, `screen-${t}`)).toBeVisible();
}

test.describe("text at 200 % and 44 px targets, on every tab", () => {
  for (const t of VISIBLE_TABS) {
    test(`${t}: 200 % text at 360 px has no horizontal scroll`, async ({ page, request }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await addPort(request, { id: "port-1", label: "[app]", project: "[proj]", showOnPhones: true, status: "up" }).catch(() => null);
      await openPaired(page);
      await openTab(page, t);
      await page.addStyleTag({ content: "html{font-size:200% !important}" });
      await page.waitForTimeout(300);
      const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bw: document.body.scrollWidth }));
      expect(m.sw, `documentElement scrollWidth ${m.sw} vs ${m.cw}`).toBeLessThanOrEqual(m.cw);
      expect(m.bw).toBeLessThanOrEqual(m.cw);
      await expect(tid(page, "tab-bar")).toBeVisible();
    });

    test(`${t}: every visible button and link is at least 44 px high and wide`, async ({ page, request }) => {
      await addPort(request, { id: "port-1", label: "[app]", project: "[proj]", showOnPhones: true, status: "up" }).catch(() => null);
      await openPaired(page);
      await openTab(page, t);
      await page.waitForTimeout(300);
      const small = await page.evaluate(() => {
        const out: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>('button, a[href], [role="button"], [role="tab"], [role="link"]')) {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          if (r.width === 0 || r.height === 0 || cs.visibility === "hidden" || cs.display === "none") continue;
          if (r.bottom < 0 || r.top > innerHeight) continue;
          if (r.height < 44 - 0.5 || r.width < 44 - 0.5) {
            out.push(`${el.getAttribute("data-testid") ?? el.tagName} "${(el.textContent ?? "").trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
          }
        }
        return out;
      });
      expect(small, "targets under 44 px").toEqual([]);
    });
  }

  test("Settings: 200 % text at 360 px has no horizontal scroll, and targets are 44 px", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openPaired(page);
    await tid(page, "avatar-button").click();
    await expect(tid(page, "screen-settings")).toBeVisible();
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, a[href], [role="button"]')]
        .filter((e) => e.getBoundingClientRect().width > 0)
        .map((e) => ({ id: e.getAttribute("data-testid") ?? e.tagName, r: e.getBoundingClientRect() }))
        .filter((x) => x.r.height < 43.5 || x.r.width < 43.5)
        .map((x) => `${x.id} ${Math.round(x.r.width)}x${Math.round(x.r.height)}`),
    );
    expect(small).toEqual([]);
    await page.addStyleTag({ content: "html{font-size:200% !important}" });
    await page.waitForTimeout(300);
    const m = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(m[0]).toBeLessThanOrEqual(m[1]);
  });
});
