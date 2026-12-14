// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Locator, type Page } from "@playwright/test";

// B10 acceptance (Lydia, written before the app): personal CalDAV events layer in Week. Contract: CONTRACT-B10.md.

const FAKE = process.env.BURST_FAKE_URL ?? "";
const WEEK = "2026-12-14";
const NOW = "2026-12-16T15:00:00Z";
const TOL = 2;
type Hooked = { __burst?: { state?: () => any } };

test.use({ viewport: { width: 1440, height: 1000 } });

const ev = (page: Page, id: string) => page.locator(`[data-testid="event"][data-event-id="${id}"]`);
const hourRow = (page: Page, h: number) => page.locator(`[data-testid="hour-row"][data-hour="${h}"]`).first();
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__burst!.state!());
const sum = (b: Record<string, number>) => Object.values(b ?? {}).reduce((a, n) => a + n, 0);

async function open(page: Page, week = WEEK) {
  await page.goto(`/?week=${week}&now=${encodeURIComponent(NOW)}`);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
  await page.waitForSelector('[data-testid="block"]');
  await page.waitForSelector('[data-testid="event"]');
}
async function box(l: Locator) {
  await l.scrollIntoViewIfNeeded();
  const b = await l.boundingBox();
  expect(b).not.toBeNull();
  return b!;
}

test.beforeEach(async ({ request }) => {
  expect(FAKE, "BURST_FAKE_URL must be set").not.toBe("");
  await request.post(`${FAKE}/__test/reset`);
});

test.describe("B10 personal events layer", () => {
  test("the app sends a REPORT to the fake's /dav/ with the Bearer token", async ({ page }) => {
    const reports: { url: string; auth: string | undefined }[] = [];
    page.on("request", (r) => {
      if (r.method() === "REPORT") reports.push({ url: r.url(), auth: r.headers()["authorization"] });
    });
    await open(page);
    expect(reports.length).toBeGreaterThan(0);
    for (const r of reports) {
      expect(r.url.startsWith(`${FAKE}/dav/`), r.url).toBe(true);
      expect(r.auth).toBe("Bearer test-token");
    }
  });

  test("fixture events show with their titles: timed, all-day and the weekly instance", async ({ page }) => {
    await open(page);
    await expect(ev(page, "b10-dentist")).toHaveCount(1);
    await expect(ev(page, "b10-dentist")).toContainText("Dentist");
    await expect(ev(page, "b10-party")).toHaveCount(1);
    await expect(ev(page, "b10-party")).toContainText("Holiday party");
    await expect(ev(page, "b10-party")).toHaveAttribute("data-all-day", "true");
    await expect(ev(page, "b10-piano@2026-12-17")).toHaveCount(1);
    await expect(ev(page, "b10-piano@2026-12-17")).toContainText("Piano lesson");
    // only the week's instance, not the neighbouring weeks'
    await expect(ev(page, "b10-piano@2026-12-24")).toHaveCount(0);
    await expect(ev(page, "b10-piano@2026-12-10")).toHaveCount(0);
  });

  test("timed events sit at their Central rows, in the right day column", async ({ page }) => {
    await open(page);
    const cases: [string, string, number, number, number][] = [
      ["b10-dentist", "2026-12-14", 9, 0, 60],
      ["b10-piano@2026-12-17", "2026-12-17", 18, 30, 60],
    ];
    const ppm = (await hourRow(page, 4).boundingBox())!.height / 60;
    for (const [id, date, h, m, mins] of cases) {
      const b = await box(ev(page, id));
      const row = await hourRow(page, h).boundingBox();
      expect(Math.abs(b.y - (row!.y + (m / 60) * row!.height)), `${id} top`).toBeLessThanOrEqual(TOL);
      expect(Math.abs(b.height - mins * ppm), `${id} height`).toBeLessThanOrEqual(TOL + 1);
      const col = await box(page.locator(`[data-testid="day-col"][data-date="${date}"]`));
      expect(b.x).toBeGreaterThanOrEqual(col.x - TOL);
      expect(b.x + b.width).toBeLessThanOrEqual(col.x + col.width + TOL);
      await expect(ev(page, id)).toHaveAttribute("data-date", date);
    }
  });

  test("the all-day event lies in its day's column", async ({ page }) => {
    await open(page);
    const b = await box(ev(page, "b10-party"));
    const col = await box(page.locator(`[data-testid="day-col"][data-date="2026-12-16"]`));
    expect(b.x).toBeGreaterThanOrEqual(col.x - TOL);
    expect(b.x + b.width).toBeLessThanOrEqual(col.x + col.width + TOL);
    await expect(ev(page, "b10-party")).toHaveAttribute("data-date", "2026-12-16");
  });

  test("the weekly event recurs: next week shows the 24th instance", async ({ page }) => {
    await open(page);
    await page.getByTestId("next").click();
    await expect.poll(async () => (await state(page)).week.start).toBe("2026-12-21");
    await expect(ev(page, "b10-piano@2026-12-24")).toHaveCount(1);
    await expect(ev(page, "b10-piano@2026-12-17")).toHaveCount(0);
    await expect(ev(page, "b10-dentist")).toHaveCount(0);
  });

  test("events are never blocks and do not change the block counts", async ({ page }) => {
    await open(page);
    expect(await page.locator('[data-testid="event"][data-testid="block"]').count()).toBe(0);
    expect(await page.locator('[data-testid="block"] [data-testid="event"], [data-testid="event"] [data-testid="block"]').count()).toBe(0);
    const ids = await page.locator('[data-testid="event"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-run-id")));
    for (const i of ids) expect(i).toBeNull(); // events carry no run id
    const domBlocks = await page.locator('[data-testid="block"]').count();
    expect(sum((await state(page)).blocks)).toBe(domBlocks);
  });

  test("the Calendars toggle hides and shows the events without a reload", async ({ page }) => {
    await open(page);
    const toggles = page.locator('[data-testid="calendar-toggle"][data-calendar-id]');
    expect(await toggles.count()).toBeGreaterThanOrEqual(1);
    await expect(page.locator('[data-testid="calendar-toggle"][data-calendar-id="personal"]')).toHaveCount(1);
    await page.evaluate(() => ((window as unknown as { __b10marker: number }).__b10marker = 1));
    const blocksBefore = await page.locator('[data-testid="block"]').count();
    const eventsBefore = await page.locator('[data-testid="event"]').count();
    expect(eventsBefore).toBeGreaterThanOrEqual(3);
    const t = page.locator('[data-testid="calendar-toggle"][data-calendar-id="personal"]');
    await t.click();
    await expect(page.locator('[data-testid="event"]:visible')).toHaveCount(0);
    expect(await page.locator('[data-testid="block"]').count()).toBe(blocksBefore);
    await t.click();
    await expect(page.locator('[data-testid="event"]:visible')).toHaveCount(eventsBefore);
    await expect(ev(page, "b10-dentist")).toBeVisible();
    await expect(ev(page, "b10-dentist")).toContainText("Dentist");
    expect(await page.evaluate(() => (window as unknown as { __b10marker?: number }).__b10marker)).toBe(1);
  });
});
