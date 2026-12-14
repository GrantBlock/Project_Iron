// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";

// B12 acceptance (Lydia, A11): Week with 500 runs renders in under 1 s. Contract: CONTRACT-B12.md.

const FAKE = process.env.BURST_FAKE_URL ?? "";
const WEEK = "2026-12-14";
const NOW = "2026-12-16T15:00:00Z";
const COUNT = 500;
type Hooked = { __burst?: { state?: () => any } };

test.use({ viewport: { width: 1440, height: 1000 } });

test.beforeEach(async ({ request }) => {
  expect(FAKE, "BURST_FAKE_URL must be set").not.toBe("");
  await request.post(`${FAKE}/__test/reset`);
  const res = await request.post(`${FAKE}/__test/seed-runs`, { data: { count: COUNT, week: WEEK } });
  expect(res.status(), "seed-runs").toBe(200);
  expect((await res.json()).seeded).toBe(COUNT);
});
test.afterEach(async ({ request }) => {
  await request.post(`${FAKE}/__test/reset`);
});

test("the fake serves the 500 seeded runs", async ({ request }) => {
  const res = await request.get(`${FAKE}/api/runs`, { headers: { Authorization: "Bearer test-token" } });
  const runs = (await res.json()) as { id: string }[];
  expect(new Set(runs.map((r) => r.id)).size).toBe(runs.length);
  expect(runs.filter((r) => r.id.startsWith("seed-")).length).toBe(COUNT);
});

test("Week with 500 runs: first full render in under 1000 ms", async ({ page }) => {
  const url = `/?week=${WEEK}&now=${encodeURIComponent(NOW)}`;
  const ready = () => page.waitForFunction(() => (window as unknown as { __b12t?: number }).__b12t !== undefined, undefined, { timeout: 60_000 });
  await page.addInitScript((n) => {
    const w = window as unknown as Hooked & { __b12t?: number };
    const tick = () => {
      try {
        const b = w.__burst?.state?.().blocks ?? {};
        const total = Object.values(b as Record<string, number>).reduce((a, x) => a + x, 0);
        if (total >= n) {
          w.__b12t = performance.now();
          return;
        }
      } catch { /* hook not installed yet */ }
      setTimeout(tick, 5);
    };
    tick();
  }, COUNT);
  await page.goto(url); // warm-up: dev server compiles, caches fill
  await ready();
  await page.goto("about:blank");
  await page.goto(url); // measured
  await ready();
  const t = await page.evaluate(() => (window as unknown as { __b12t: number }).__b12t);
  const s = await page.evaluate(() => (window as unknown as Hooked).__burst!.state!());
  const total = Object.values(s.blocks as Record<string, number>).reduce((a, x) => a + x, 0);
  expect(total).toBeGreaterThanOrEqual(COUNT);
  expect(await page.locator('[data-testid="block"]').count()).toBe(total);
  console.log(`B12 week render with ${total} blocks: ${t.toFixed(0)} ms`);
  expect(t, `render took ${t} ms`).toBeLessThan(1000);
});
