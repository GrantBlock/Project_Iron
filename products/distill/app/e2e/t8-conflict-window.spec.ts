// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { fake4, installFakeBridge4, type T4Seed } from "../test/t4-fake-bridge";
import { installT8Sync, t8, type T8Snapshot, type T8SyncOptions } from "../test/t8-fake-bridge";
import { PC2, SHARED, WIN_BASE, WIN_MERGED_BOTH, WIN_MERGED_MINE, WIN_MERGED_THEIRS, WIN_MINE, WIN_PATH, WIN_REQUEST, WIN_THEIRS } from "../test/t8-fixtures";

// T8 acceptance (Lydia, before the code): the in-app Jolt conflict window and the sync state in the browser build (`pnpm e2e`), on the fake bridge
// with the T8 members of test/t8-fake-bridge.ts: `window.distill.sync` (state, onChange, conflict, resolve) and, in some tests, `window.distill.jolt`.
// What the host and the disk do with each choice is judged in test/t8-sync-ipc.test.ts and e2e-electron/t8-sync.spec.ts; here the window, the
// badge, the pill and the platform calls. Contract and test ids: test/T8-CONTRACT.md. Waits are polls; the only timed waits prove an absence.
test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

interface Tab { id: string; path: string | null; title: string; dirty: boolean; conflict?: boolean }
interface State { tabs: Tab[]; syncState: string; sync: T8Snapshot }
type Hooked = { __distill?: { state?: () => State } };
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const win = (page: Page) => page.getByTestId("conflict-window");
const pill = (page: Page) => page.getByTestId("sync-pill");
const row = (page: Page) => page.locator(`[data-testid="tree-item"][data-library="${SHARED.id}"][data-path="${WIN_PATH}"]`).getByTestId("note-row");
const tab = (page: Page) => page.getByRole("tab").filter({ hasText: "Conveyor retrofit" });

const CONFLICT: T8Snapshot = {
  state: "conflict",
  queued: 0,
  conflicts: [{ library: SHARED.id, path: WIN_PATH, mineRev: "r41", theirsRev: "r42", theirsPC: PC2, detectedAt: "2026-12-14T10:00:00.000Z" }],
};
const seed = (): T4Seed => ({ libraries: [{ id: SHARED.id, name: SHARED.name, scope: "shared", files: { [WIN_PATH]: WIN_MINE } }], host: "online" });

async function boot(page: Page, opts: Partial<T8SyncOptions> | null = {}, openNote = true) {
  await page.addInitScript(installFakeBridge4, seed());
  if (opts) await page.addInitScript(installT8Sync, { request: WIN_REQUEST, ...opts });
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
  await expect(row(page)).toBeVisible();
  if (openNote) {
    await row(page).click();
    await expect(page.getByTestId("editor")).toBeVisible();
  }
}
const raise = async (page: Page) => {
  await t8.set(page, CONFLICT);
  await expect(win(page)).toBeVisible();
};
const quiet = (page: Page, ms = 1200) => page.waitForTimeout(ms); // proves an absence only

test.describe("[T8] sync state and the sync pill", () => {
  const cases: [string, T8Snapshot, string][] = [
    ["online", { state: "online", queued: 0, conflicts: [] }, "Synced"],
    ["syncing", { state: "syncing", queued: 1, conflicts: [] }, "Syncing"],
    ["offline, nothing queued", { state: "offline", queued: 0, conflicts: [] }, "Offline"],
    ["offline, 1 queued", { state: "offline", queued: 1, conflicts: [] }, "Offline, 1 queued"],
    ["offline, 2 queued", { state: "offline", queued: 2, conflicts: [] }, "Offline, 2 queued"],
    ["conflict", CONFLICT, "Conflict · 1"],
    ["no host", { state: "no-host", queued: 0, conflicts: [] }, "No Netting host"],
  ];
  for (const [name, snap, text] of cases) {
    test(`${name}: the pill says "${text}" and state().sync is the bridge's snapshot`, async ({ page }) => {
      await boot(page, { snapshot: { state: "online", queued: 0, conflicts: [] } }, false);
      await t8.set(page, snap);
      await expect(pill(page)).toHaveText(text);
      const s = (await state(page)).sync;
      expect(Object.keys(s).sort()).toEqual(["conflicts", "queued", "state"]);
      expect(s.state).toBe(snap.state);
      expect(s.queued).toBe(snap.queued);
      expect(s.conflicts.map((c) => [c.path, c.theirsPC, c.mineRev, c.theirsRev])).toEqual(snap.conflicts.map((c) => [c.path, c.theirsPC, c.mineRev, c.theirsRev]));
      // The window follows an open conflict; the pill never needs it.
      if (snap.state !== "conflict") await expect(win(page)).toHaveCount(0);
    });
  }

  test("a bridge with no sync member (the other browser tests' fake bridge) still works: state().sync follows syncState, nothing queued", async ({ page }) => {
    await boot(page, null, false);
    await expect.poll(async () => (await state(page)).sync).toEqual({ state: "online", queued: 0, conflicts: [] });
    await fake4(page).setHost("offline");
    await expect(pill(page)).toHaveText("Offline", { timeout: 15000 });
    expect((await state(page)).sync).toEqual({ state: "offline", queued: 0, conflicts: [] });
  });
});

test.describe("[T8] the conflict window (design screen 7)", () => {
  test("a conflict opens the window by itself: path, revisions, both versions, the summary and the three buttons; the tab gets the Conflict badge, a banner shows", async ({ page }) => {
    await boot(page);
    await expect(page.getByTestId("tab-conflict")).toHaveCount(0);
    await raise(page);
    const w = win(page);
    await expect(w).toHaveAttribute("role", "dialog");
    await expect(w.getByTestId("conflict-title")).toContainText("Jolt");
    await expect(w.getByTestId("conflict-title")).toContainText(/conflict/i);
    await expect(w.getByTestId("conflict-path")).toContainText(`${SHARED.name}/${WIN_PATH}`);
    await expect(w.getByTestId("conflict-revs")).toContainText("r41");
    await expect(w.getByTestId("conflict-revs")).toContainText("r42");
    await expect(w.getByTestId("conflict-mine")).toContainText("This PC");
    await expect(w.getByTestId("conflict-mine")).toContainText("pc-1");
    await expect(w.getByTestId("conflict-theirs")).toContainText("Netting");
    await expect(w.getByTestId("conflict-theirs")).toContainText("pc-2");
    // Each side's text is exactly its version (the design draws the changed lines in colour: conflict-change marks them).
    expect(((await w.getByTestId("conflict-mine-text").textContent()) ?? "").replace(/\s+/g, " ")).toContain("Confirm drive frame size with the vendor, due Dec 18");
    await expect(w.getByTestId("conflict-mine-text")).toContainText("Target speed 42 ft/min at the infeed");
    await expect(w.getByTestId("conflict-theirs-text")).toContainText("Reset side guide to 11-1/4 in (from jam review)");
    await expect(w.getByTestId("conflict-theirs-text")).toContainText("Target speed 38 ft/min at the infeed");
    expect(await w.getByTestId("conflict-mine-text").getByTestId("conflict-change").count()).toBeGreaterThanOrEqual(2);
    expect(await w.getByTestId("conflict-theirs-text").getByTestId("conflict-change").count()).toBeGreaterThanOrEqual(2);
    await expect(w.getByTestId("conflict-summary")).toContainText(/2 changes don.t overlap/i);
    await expect(w.getByTestId("conflict-summary")).toContainText(/\b1 does\b/i);
    await expect(w.getByRole("button", { name: "Save as a copy" })).toBeVisible();
    await expect(w.getByRole("button", { name: "Merge…" })).toBeVisible();
    await expect(w.getByRole("button", { name: "Overwrite" })).toBeVisible();
    await expect(w.getByTestId("conflict-close")).toBeVisible();

    // Tab, state, banner.
    await expect(tab(page).getByTestId("tab-conflict")).toBeVisible();
    await expect(tab(page).getByTestId("tab-conflict")).toHaveText(/conflict/i);
    expect((await state(page)).tabs.find((t) => t.path === WIN_PATH)).toMatchObject({ conflict: true });
    await expect(page.getByTestId("conflict-banner")).toContainText("Conflict");
    await expect(page.getByTestId("conflict-banner")).toContainText(/nothing is lost until you choose/i);
    expect(await t8.resolved(page)).toEqual([]);
  });

  test("Save as a copy: the platform gets { choice: 'copy', copyPath } with the suggested name, nothing else; the window closes and a notice names the copy", async ({ page }) => {
    await boot(page);
    await raise(page);
    await win(page).getByTestId("conflict-copy").click();
    await expect(win(page)).toHaveCount(0);
    expect(await t8.resolved(page)).toEqual([{ library: SHARED.id, path: WIN_PATH, resolution: { choice: "copy", copyPath: WIN_REQUEST.suggestedCopyPath } }]);
    await expect(page.getByTestId("conflict-notice")).toContainText("Conveyor retrofit (copy from pc-1 2026-12-14)");
    await expect(page.getByTestId("tab-conflict")).toHaveCount(0);
    await expect(page.getByTestId("conflict-banner")).toHaveCount(0);
    await expect(pill(page)).toHaveText("Synced");
  });

  test("Overwrite: the platform gets { choice: 'overwrite' }; the notice says the replaced version is in the trash", async ({ page }) => {
    await boot(page);
    await raise(page);
    await win(page).getByTestId("conflict-overwrite").click();
    await expect(win(page)).toHaveCount(0);
    expect(await t8.resolved(page)).toEqual([{ library: SHARED.id, path: WIN_PATH, resolution: { choice: "overwrite" } }]);
    await expect(page.getByTestId("conflict-notice")).toContainText(/trash/i);
  });

  test("Merge: the view opens with the non-overlapping changes already in and asks about the one overlap; Back returns to the two versions", async ({ page }) => {
    await boot(page);
    await raise(page);
    const w = win(page);
    await w.getByTestId("conflict-merge").click();
    await expect(w.getByTestId("conflict-merge-view")).toBeVisible();
    await expect(w.getByTestId("conflict-merge-intro")).toContainText(/don.t overlap are already in/i);
    const merged = w.getByTestId("conflict-merged-text");
    await expect(merged).toContainText("Confirm drive frame size with the vendor, due Dec 18");
    await expect(merged).toContainText("Reset side guide to 11-1/4 in (from jam review)");
    await expect(w.getByTestId("merge-overlap")).toHaveCount(1);
    await expect(w.getByTestId("merge-overlap")).toContainText("Scope");
    await expect(w.getByTestId("conflict-mine-text")).toHaveCount(0);
    await w.getByTestId("conflict-back").click();
    await expect(w.getByTestId("conflict-mine-text")).toBeVisible();
    await expect(w.getByTestId("conflict-merge-view")).toHaveCount(0);
    expect(await t8.resolved(page)).toEqual([]);
  });

  const picks: [string, string][] = [
    ["keep-mine", WIN_MERGED_MINE],
    ["keep-theirs", WIN_MERGED_THEIRS],
    ["keep-both", WIN_MERGED_BOTH],
  ];
  for (const [pick, text] of picks) {
    test(`Merge with ${pick}: Save merged version hands the platform exactly the merged text (the pick for the overlap, every other change in)`, async ({ page }) => {
      await boot(page);
      await raise(page);
      const w = win(page);
      await w.getByTestId("conflict-merge").click();
      const o = w.getByTestId("merge-overlap");
      await expect(o.getByTestId("keep-theirs")).toHaveAttribute("aria-pressed", "true"); // the design's default
      await o.getByTestId(pick).click();
      await expect(o.getByTestId(pick)).toHaveAttribute("aria-pressed", "true");
      await expect(o.getByTestId(pick === "keep-mine" ? "keep-theirs" : "keep-mine")).toHaveAttribute("aria-pressed", "false");
      await w.getByTestId("conflict-save-merged").click();
      await expect(w).toHaveCount(0);
      expect(await t8.resolved(page)).toEqual([{ library: SHARED.id, path: WIN_PATH, resolution: { choice: "merge", text } }]);
    });
  }

  test("Merge with no pick touched: the pressed default (theirs) is what is saved", async ({ page }) => {
    await boot(page);
    await raise(page);
    await win(page).getByTestId("conflict-merge").click();
    await win(page).getByTestId("conflict-save-merged").click();
    expect(await t8.resolved(page)).toEqual([{ library: SHARED.id, path: WIN_PATH, resolution: { choice: "merge", text: WIN_MERGED_THEIRS } }]);
  });

  test("the merge text is built from the base, mine and theirs of the request (a different note gives a different merge, no overlap asked when none)", async ({ page }) => {
    const base = "# N\n\nalpha\n\nbeta\n\ngamma\n";
    const mine = "# N\n\nalpha one\n\nbeta\n\ngamma\n";
    const theirs = "# N\n\nalpha\n\nbeta\n\ngamma two\n";
    await boot(page, { request: { ...WIN_REQUEST, base, mine, theirs } });
    await raise(page);
    const w = win(page);
    await expect(w.getByTestId("conflict-summary")).toContainText(/2 changes don.t overlap/i);
    await w.getByTestId("conflict-merge").click();
    await expect(w.getByTestId("merge-overlap")).toHaveCount(0);
    await w.getByTestId("conflict-save-merged").click();
    expect(await t8.resolved(page)).toEqual([{ library: SHARED.id, path: WIN_PATH, resolution: { choice: "merge", text: "# N\n\nalpha one\n\nbeta\n\ngamma two\n" } }]);
  });

  test("closing the window (its button, then Escape) resolves nothing: the conflict stays open, the tab keeps its badge, the badge brings the window back", async ({ page }) => {
    await boot(page);
    await raise(page);
    await win(page).getByTestId("conflict-close").click();
    await expect(win(page)).toHaveCount(0);
    await quiet(page);
    await expect(win(page)).toHaveCount(0); // it does not pop up again by itself
    expect(await t8.resolved(page)).toEqual([]);
    expect((await state(page)).sync.state).toBe("conflict");
    expect((await state(page)).sync.conflicts).toHaveLength(1);
    await expect(tab(page).getByTestId("tab-conflict")).toBeVisible();
    await expect(pill(page)).toHaveText("Conflict · 1");

    await tab(page).getByTestId("tab-conflict").click();
    await expect(win(page)).toBeVisible();
    await expect(win(page).getByTestId("conflict-mine-text")).toBeVisible(); // the pick step again, not where it was left
    await page.keyboard.press("Escape");
    await expect(win(page)).toHaveCount(0);
    expect(await t8.resolved(page)).toEqual([]);
    expect((await state(page)).sync.conflicts).toHaveLength(1);

    // The same conflict is still resolvable.
    await page.getByTestId("tab-conflict").click();
    await win(page).getByTestId("conflict-copy").click();
    expect((await t8.resolved(page)).map((r) => (r.resolution as { choice: string }).choice)).toEqual(["copy"]);
  });

  test("closing from the merge view leaves nothing written either", async ({ page }) => {
    await boot(page);
    await raise(page);
    await win(page).getByTestId("conflict-merge").click();
    await win(page).getByTestId("conflict-close").click();
    await expect(win(page)).toHaveCount(0);
    expect(await t8.resolved(page)).toEqual([]);
    expect((await state(page)).sync.conflicts).toHaveLength(1);
  });

  test("a conflict on a note with no open tab opens the window too; closed, it leaves no badge (no tab) but the pill still says Conflict · 1", async ({ page }) => {
    await boot(page, {}, false);
    await expect(page.getByTestId("tab")).toHaveCount(0);
    await raise(page);
    await win(page).getByTestId("conflict-close").click();
    await expect(win(page)).toHaveCount(0);
    await expect(page.getByTestId("tab-conflict")).toHaveCount(0);
    await expect(pill(page)).toHaveText("Conflict · 1");
    expect(await t8.resolved(page)).toEqual([]);
  });

  test("a note that is not in conflict has no badge: the badge is on the tab of the conflicting note only", async ({ page }) => {
    await boot(page);
    await raise(page);
    await win(page).getByTestId("conflict-close").click();
    await page.keyboard.press("Control+n");
    await expect(page.getByTestId("tab")).toHaveCount(2);
    await expect(page.getByTestId("tab-conflict")).toHaveCount(1);
    await expect(tab(page).getByTestId("tab-conflict")).toHaveCount(1);
  });
});

test.describe("[T8] the window is behind `platform`: a bridge that offers jolt.resolveConflict replaces the in-app window (ISSUES 8)", () => {
  test("the bridge's answer is used: no in-app window, the request has path, mine, theirs, baseRev (and the extras of the contract), and its copy answer reaches sync.resolve", async ({ page }) => {
    await boot(page, { jolt: "copy" });
    await t8.set(page, CONFLICT);
    await expect.poll(async () => (await t8.joltCalls(page)).length).toBe(1);
    const req = (await t8.joltCalls(page))[0] as Record<string, unknown>;
    expect(req).toMatchObject({ path: WIN_PATH, mine: WIN_MINE, theirs: WIN_THEIRS, base: WIN_BASE, baseRev: "r41", theirsRev: "r42", theirsPC: "pc-2", thisPC: "pc-1", suggestedCopyPath: WIN_REQUEST.suggestedCopyPath });
    await expect.poll(async () => (await t8.resolved(page)).length).toBe(1);
    expect(await t8.resolved(page)).toEqual([{ library: SHARED.id, path: WIN_PATH, resolution: { choice: "copy", copyPath: WIN_REQUEST.suggestedCopyPath } }]);
    await expect(win(page)).toHaveCount(0);
  });

  test("an overwrite answer reaches sync.resolve as { choice: 'overwrite' }", async ({ page }) => {
    await boot(page, { jolt: "overwrite" });
    await t8.set(page, CONFLICT);
    await expect.poll(async () => (await t8.resolved(page)).length).toBe(1);
    expect((await t8.resolved(page))[0].resolution).toEqual({ choice: "overwrite" });
  });

  test("a closed window (the bridge answers null) resolves nothing: the conflict stays open and the badge stays", async ({ page }) => {
    await boot(page, { jolt: "close" });
    await t8.set(page, CONFLICT);
    await expect.poll(async () => (await t8.joltCalls(page)).length).toBe(1);
    await quiet(page);
    expect(await t8.resolved(page)).toEqual([]);
    await expect(win(page)).toHaveCount(0);
    await expect(tab(page).getByTestId("tab-conflict")).toBeVisible();
    expect((await state(page)).sync.state).toBe("conflict");
    // The badge asks again.
    await tab(page).getByTestId("tab-conflict").click();
    await expect.poll(async () => (await t8.joltCalls(page)).length).toBe(2);
  });
});
