// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";

// B12 acceptance (Lydia, A12): no request leaves the app origin or the fake's origin. Contract: CONTRACT-B12.md.

const FAKE = process.env.BURST_FAKE_URL ?? "";
const WEEK = "2026-12-14";
const NOW = "2026-12-16T15:00:00Z";
type Hooked = { __burst?: { state?: () => any } };

test.use({ viewport: { width: 1440, height: 1000 } });

const stripScheme = (u: URL) => `${u.protocol === "wss:" ? "https:" : u.protocol === "ws:" ? "http:" : u.protocol}//${u.host}`;

test("every request and WebSocket goes to the app origin or the fake, nothing else", async ({ page, request }) => {
  expect(FAKE, "BURST_FAKE_URL must be set").not.toBe("");
  await request.post(`${FAKE}/__test/reset`);
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  page.on("websocket", (ws) => urls.push(ws.url()));

  await page.goto(`/?week=${WEEK}&now=${encodeURIComponent(NOW)}`);
  const appOrigin = new URL(page.url()).origin;
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
  await page.waitForSelector('[data-testid="block"]');
  expect(await page.locator('[data-testid="block"]').count()).toBeGreaterThan(0);

  await page.locator('[data-testid="block"]').first().click();
  await page.waitForTimeout(300);

  const steps = async (id: string, view: string) => {
    const c = page.getByTestId(id);
    if ((await c.count()) === 0) return;
    await c.first().click();
    await expect.poll(async () => (await page.evaluate(() => (window as unknown as Hooked).__burst!.state!())).view).toBe(view);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(300);
  };
  await steps("view-day", "day");
  await steps("view-month", "month");
  await steps("view-week", "week");
  await page.waitForSelector('[data-testid="block"]');
  await page.locator('[data-testid="block"]').first().click().catch(() => undefined);
  await page.waitForTimeout(300);

  const fakeOrigin = new URL(FAKE).origin;
  expect(urls.length).toBeGreaterThan(0);
  const bad: string[] = [];
  let toFake = 0;
  for (const u of urls) {
    let url: URL;
    try {
      url = new URL(u);
    } catch {
      bad.push(u);
      continue;
    }
    if (["data:", "blob:", "about:"].includes(url.protocol)) continue;
    if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) {
      bad.push(u);
      continue;
    }
    const o = stripScheme(url);
    if (o === fakeOrigin) toFake++;
    if (o !== appOrigin && o !== fakeOrigin) bad.push(u);
  }
  expect(toFake, "the app loaded data from the fake").toBeGreaterThan(0);
  expect(bad, `foreign requests: ${bad.join(", ")}`).toEqual([]);
  expect(urls.filter((u) => /fonts\.(googleapis|gstatic)\.com/.test(u))).toEqual([]);
});
