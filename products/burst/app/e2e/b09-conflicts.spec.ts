// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";

// B09 acceptance (Lydia, written before the app): badges, Conflicts list. Contract: CONTRACT-B09.md.

const FAKE = process.env.BURST_FAKE_URL ?? "";
const WEEK = "2026-12-14";
const NOW = "2026-12-16T15:30:00Z";
const FROM = "2026-12-14T06:00:00Z";
const TO = "2026-12-21T06:00:00Z";

type Conflict = { id: string; runIds: string[]; rule: string; severity: string };
type Hooked = { __burst?: { state?: () => any } };

test.use({ viewport: { width: 1440, height: 1000 } });

const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__burst!.state!());
let conflicts: Conflict[];

test.beforeEach(async ({ page, request }) => {
  expect(FAKE, "BURST_FAKE_URL must be set").not.toBe("");
  await request.post(`${FAKE}/__test/reset`);
  const res = await request.get(`${FAKE}/api/conflicts?from=${encodeURIComponent(FROM)}&to=${encodeURIComponent(TO)}`, { headers: { Authorization: "Bearer test-token" } });
  expect(res.ok()).toBeTruthy();
  conflicts = await res.json();
  expect(conflicts.length).toBeGreaterThanOrEqual(5);
  await page.goto(`/?week=${WEEK}&now=${encodeURIComponent(NOW)}`);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
  await page.waitForSelector('[data-testid="block"]');
});

test("blocks of a conflict carry a conflict-badge; others do not", async ({ page }) => {
  const inConflict = new Set(conflicts.flatMap((c) => c.runIds));
  for (const id of inConflict) {
    const blk = page.locator(`[data-testid="block"][data-run-id="${id}"]`).first();
    await expect(blk, `block ${id} exists`).toHaveCount(1);
    await expect(blk.locator('[data-testid="conflict-badge"]').first()).toBeVisible();
  }
  const ids = await page.locator('[data-testid="block"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.runId ?? ""));
  const clean = ids.filter((id) => !inConflict.has(id));
  expect(clean.length).toBeGreaterThan(0);
  for (const id of clean) await expect(page.locator(`[data-testid="block"][data-run-id="${id}"] [data-testid="conflict-badge"]`)).toHaveCount(0);
});

test("Conflicts list count equals GET /api/conflicts for the week", async ({ page }) => {
  await expect(page.locator('[data-testid="conflicts-list"]')).toBeVisible();
  const items = page.locator('[data-testid="conflicts-list"] [data-testid="conflict-item"]');
  await expect(items).toHaveCount(conflicts.length);
  const rules = await items.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.rule ?? "").sort());
  expect(rules).toEqual(conflicts.map((c) => c.rule).sort());
});

test("clicking an item selects one of its runs", async ({ page }) => {
  expect((await state(page)).selectedRunId).toBeNull();
  const items = page.locator('[data-testid="conflicts-list"] [data-testid="conflict-item"]');
  const n = await items.count();
  expect(n).toBeGreaterThan(0);
  for (const rule of [...new Set(conflicts.map((c) => c.rule))]) {
    const item = page.locator(`[data-testid="conflicts-list"] [data-testid="conflict-item"][data-rule="${rule}"]`).first();
    await item.click();
    const sel = (await state(page)).selectedRunId as string;
    const ok = conflicts.filter((c) => c.rule === rule).some((c) => c.runIds.includes(sel));
    expect(ok, `selected ${sel} belongs to a ${rule} conflict`).toBe(true);
  }
});
