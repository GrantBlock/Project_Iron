// SPDX-License-Identifier: AGPL-3.0-only
// B12 screenshots and Month timing (Hrongar). Run with `pnpm shots`; writes products/burst/reports/B12/.
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, "../../reports/B12");
const BOARD = resolve(here, "../../../netting/desktop/apps/burst/Main.dc.html");
const FAKE = process.env.BURST_FAKE_URL ?? "";
const Q = `week=2026-12-14&now=${encodeURIComponent("2026-12-16T15:00:00Z")}`;
type Hooked = { __burst?: { state?: () => any } };
const state = (p: Page) => p.evaluate(() => (window as unknown as Hooked).__burst!.state!());

test.use({ viewport: { width: 1440, height: 1000 } });
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));
test.beforeEach(async ({ request }) => { await request.post(`${FAKE}/__test/reset`); });
test.afterEach(async ({ request }) => { await request.post(`${FAKE}/__test/reset`); });

async function open(page: Page, q: string) {
  await page.goto(`/?${q}`);
  await page.waitForFunction(() => Object.keys((window as unknown as Hooked).__burst?.state?.().blocks ?? {}).length > 0);
  await page.waitForTimeout(400); // fonts, live status, calendars
}

test("screenshots of the views and the prototype board", async ({ page }) => {
  await open(page, Q);
  await page.screenshot({ path: `${OUT}/week.png` });
  await page.locator('[data-testid="block"][data-run-id="r-1214-hrongar"]').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/detail.png` });
  await page.locator(".sidebar").first().screenshot({ path: `${OUT}/sidebar.png` });
  await open(page, `${Q}&lanes=agent`);
  await page.screenshot({ path: `${OUT}/lanes.png` });
  await open(page, `${Q}&view=day&date=2026-12-16`);
  await page.screenshot({ path: `${OUT}/day.png` });
  await open(page, `${Q}&view=month&date=2026-12-16`);
  await page.screenshot({ path: `${OUT}/month.png` });
  await page.goto(pathToFileURL(BOARD).href);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/prototype-main.png` });
});

test("Month: 12 steps back with 500 seeded runs", async ({ page, request }) => {
  expect((await request.post(`${FAKE}/__test/seed-runs`, { data: { count: 500, week: "2026-12-14" } })).status()).toBe(200);
  await open(page, `${Q}&view=month&date=2026-12-16`);
  const steps: { date: string; ms: number }[] = [];
  for (let i = 0; i < 12; i++) {
    const before = (await state(page)).date as string;
    const t0 = await page.evaluate(() => performance.now());
    await page.getByTestId("prev").first().click();
    // Time until the hook shows the new month and the grid has been painted (two animation frames).
    const t1 = await page.evaluate(async (b) => {
      const w = window as unknown as Hooked;
      while (w.__burst!.state!().date === b) await new Promise((r) => setTimeout(r, 2));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now();
    }, before);
    steps.push({ date: (await state(page)).date, ms: Math.round(t1 - t0) });
  }
  const ms = steps.map((s) => s.ms);
  const summary = { steps, max: Math.max(...ms), mean: Math.round(ms.reduce((a, b) => a + b, 0) / ms.length) };
  writeFileSync(`${OUT}/month-steps.json`, JSON.stringify(summary, null, 2) + "\n");
  console.log(`B12 month steps: ${ms.join(", ")} ms (max ${summary.max})`);
  expect(summary.max).toBeLessThan(1000);
});
