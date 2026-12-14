// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { installFakeBridge4, type T4Seed } from "../test/t4-fake-bridge";
import { installT8Sync, t8, type T8Snapshot } from "../test/t8-fake-bridge";
import { SHARED, WIN_MINE, WIN_PATH, WIN_REQUEST } from "../test/t8-fixtures";

// T8 round 2 (Lydia, before the code): review r1 must-fix 3, Planner (A) choice (a). A queued write the host refuses (the note was moved or deleted on
// another PC) is a conflict whose host side is missing: `theirs: null` in the request, `hostMissing: true` in the snapshot's conflict. The pill says
// "Conflict · 1" (never "Synced"), the window opens, offers Save as a copy, and has Merge… and Overwrite disabled with an explanation.
// Contract: test/T8-CONTRACT.md "Round 2".
test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });
type Hooked = { __distill?: { state?: () => { tabs: { conflict?: boolean }[]; sync: T8Snapshot } } };
const win = (page: Page) => page.getByTestId("conflict-window");
const row = (page: Page) => page.locator(`[data-testid="tree-item"][data-library="${SHARED.id}"][data-path="${WIN_PATH}"]`).getByTestId("note-row");
const seed = (): T4Seed => ({ libraries: [{ id: SHARED.id, name: SHARED.name, scope: "shared", files: { [WIN_PATH]: WIN_MINE } }], host: "online" });
const MISSING = {
  state: "conflict",
  queued: 0,
  conflicts: [{ library: SHARED.id, path: WIN_PATH, mineRev: "r41", theirsRev: "", theirsPC: "unknown", hostMissing: true, detectedAt: "2026-12-14T10:00:00.000Z" }],
} as unknown as T8Snapshot;
const REQUEST = { ...WIN_REQUEST, theirs: null, theirsRev: "", theirsPC: "unknown" };

async function boot(page: Page) {
  await page.addInitScript(installFakeBridge4, seed());
  await page.addInitScript(installT8Sync, { request: REQUEST, snapshot: { state: "online" as const, queued: 0, conflicts: [] } });
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
  await expect(row(page)).toBeVisible();
  await row(page).click();
  await expect(page.getByTestId("editor")).toBeVisible();
  await t8.set(page, MISSING);
}

test.describe("[T8 r2] a conflict whose host side is missing", () => {
  test("the pill says Conflict · 1 (not Synced), the tab has the badge, state().sync carries the conflict", async ({ page }) => {
    await boot(page);
    await expect(page.getByTestId("sync-pill")).toHaveText("Conflict · 1");
    await expect(page.getByTestId("tab-conflict")).toBeVisible();
    const s = await page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
    expect(s.sync.state).toBe("conflict");
    expect(s.sync.conflicts[0]).toMatchObject({ path: WIN_PATH, hostMissing: true });
  });

  test("the window opens: only Save as a copy can be used; Merge… and Overwrite are disabled and the window says why", async ({ page }) => {
    await boot(page);
    const w = win(page);
    await expect(w).toBeVisible();
    await expect(w.getByTestId("conflict-host-missing")).toContainText(/moved or deleted/i);
    await expect(w.getByTestId("conflict-copy")).toBeEnabled();
    await expect(w.getByTestId("conflict-merge")).toBeDisabled();
    await expect(w.getByTestId("conflict-overwrite")).toBeDisabled();
    await expect(w.getByTestId("conflict-mine-text")).toContainText("Confirm drive frame size with the vendor");
  });

  test("Save as a copy answers { choice: 'copy', copyPath: suggestedCopyPath } and the notice names the copy", async ({ page }) => {
    await boot(page);
    await win(page).getByTestId("conflict-copy").click();
    await expect.poll(() => t8.resolved(page)).toEqual([{ library: SHARED.id, path: WIN_PATH, resolution: { choice: "copy", copyPath: REQUEST.suggestedCopyPath } }]);
    await expect(win(page)).toHaveCount(0);
    await expect(page.getByTestId("conflict-notice")).toContainText("Conveyor retrofit (copy from pc-1 2026-12-14)");
  });

  test("a click on a disabled Merge… or Overwrite resolves nothing", async ({ page }) => {
    await boot(page);
    await win(page).getByTestId("conflict-overwrite").click({ force: true, trial: false }).catch(() => undefined);
    await win(page).getByTestId("conflict-merge").click({ force: true }).catch(() => undefined);
    await page.waitForTimeout(500); // proves an absence only
    expect(await t8.resolved(page)).toEqual([]);
    await expect(win(page)).toBeVisible();
  });
});
