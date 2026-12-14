import { expect, test } from "@playwright/test";
import { TABS, gotoTab } from "./helpers";
import { openPaired } from "./helpers/pair";

// H1 acceptance (SPEC Acceptance 3): the app and its service worker request nothing but the fake Netting origin.
// Fonts are bundled, so there are no font CDN requests either. (Later tasks add *.ports.localhost port origins here.)

test("walking all four tabs requests only the fake origin; fonts are bundled", async ({ page, context, baseURL }) => {
  const fakeOrigin = new URL(baseURL!).origin;
  const seen: string[] = [];
  const record = (url: string) => {
    if (/^(data|blob|about):/.test(url)) return;
    seen.push(url);
  };
  context.on("request", (r) => record(r.url())); // pages and service workers
  page.on("request", (r) => record(r.url()));

  await openPaired(page); // H3: pairing itself must also stay on the fake origin
  for (const t of TABS) await gotoTab(page, t);
  await gotoTab(page, "home");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500); // let the service worker install and precache

  const foreign = seen.filter((u) => new URL(u).origin !== fakeOrigin);
  expect(foreign, `requests outside ${fakeOrigin}`).toEqual([]);
  expect(seen.length).toBeGreaterThan(0);

  // Overpass and Overpass Mono were loaded, from the fake origin.
  const fonts = seen.filter((u) => /\.woff2?(\?|$)/.test(u));
  expect(fonts.length).toBeGreaterThanOrEqual(1);
  const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/['"]/g, "")));
  expect(loaded.some((f) => /overpass/i.test(f))).toBe(true);
});
