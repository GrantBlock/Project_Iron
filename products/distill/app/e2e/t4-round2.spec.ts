// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fake4, installFakeBridge4 } from "../test/t4-fake-bridge";
import { LOCAL, SHARED, t4Seed } from "../test/t4-fixtures";

// T4 round 2 (Lydia), review r1 should-fix 3 and 5, and the editor side of must-fix 1: on the T4 fake bridge (`pnpm e2e`).
// Contract: test/T4-CONTRACT.md "Round 2". Written before the code. The unit tests of the transfer itself are test/t4-transfer-r2.test.ts.

test.use({ timezoneId: "UTC", viewport: { width: 1440, height: 900 } });

interface Tab { id: string; path: string | null; title: string; dirty: boolean }
interface State { tabs: Tab[]; activeTab: string | null; sidebar: { selected: string | null; recent: string[]; pinned: string[] } }
type Hooked = { __distill?: { state?: () => State } };
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const editor = (page: Page) => page.getByTestId("editor");
const item = (page: Page, lib: string, path: string): Locator => page.locator(`[data-testid="tree-item"][data-library="${lib}"][data-path="${path}"]`);
const noteRow = (page: Page, lib: string, path: string) => item(page, lib, path).getByTestId("note-row");
const libHeader = (page: Page, lib: string) => page.getByTestId(`library-${lib}`).getByTestId("library-header");
const menu = (page: Page) => page.getByRole("menu", { name: "Actions" });

const PUMP = "Projects/Pump skid notes.md";
const PUMP_KEY = `${LOCAL.id}:${PUMP}`;

async function boot(page: Page) {
  await page.addInitScript(installFakeBridge4, t4Seed());
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
  await expect(noteRow(page, LOCAL.id, "Index.md")).toBeVisible();
  return fake4(page);
}
async function openNote(page: Page, lib: string, path: string) {
  await noteRow(page, lib, path).click();
  await expect
    .poll(async () => {
      const s = await state(page);
      return s.tabs.find((t) => t.id === s.activeTab)?.path;
    })
    .toBe(path);
  await expect(editor(page)).toBeVisible();
}
async function endOfNote(page: Page) {
  await editor(page).click();
  await page.keyboard.press("Control+End");
}

test.describe("title-driven rename with two tabs of one note (review r1 should-fix 3)", () => {
  test("both tabs retarget, both save fine to the new file, and Recent, Pinned and selected follow", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL.id, "Projects/Conveyor retrofit.md");
    await editor(page).getByText("Pump skid notes", { exact: true }).click(); // a link always opens a new tab
    await expect.poll(async () => (await state(page)).tabs.filter((t) => t.path === PUMP).length).toBe(1);
    await page.getByTestId("tab").first().click();
    await editor(page).getByText("Pump skid notes", { exact: true }).click();
    await expect.poll(async () => (await state(page)).tabs.filter((t) => t.path === PUMP).length).toBe(2);
    // Recent, Pinned, selected all name the note.
    await noteRow(page, LOCAL.id, PUMP).click();
    await item(page, LOCAL.id, PUMP).click({ button: "right" });
    await menu(page).getByRole("menuitem", { name: "Pin", exact: true }).click();
    const before = (await state(page)).sidebar;
    expect(before.pinned).toEqual([PUMP_KEY]);
    expect(before.recent).toContain(PUMP_KEY);
    expect(before.selected).toBe(PUMP_KEY);
    const pumpTabs = async () => (await state(page)).tabs.map((t, i) => ({ ...t, i })).filter((t) => t.path === PUMP || t.path === "Projects/Pump skid.md");
    const active = (await state(page)).activeTab;
    // Change the title in the tab that is active: "# Pump skid notes" -> "# Pump skid".
    await editor(page).click();
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("End");
    for (let i = 0; i < 6; i++) await page.keyboard.press("Backspace");
    const dialog = page.getByRole("dialog", { name: /rename/i });
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await dialog.getByRole("button", { name: "Rename file" }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => f.has(LOCAL.id, "Projects/Pump skid.md"), { timeout: 5000 }).toBe(true);
    // Both tabs of the note follow it.
    await expect.poll(async () => (await pumpTabs()).map((t) => t.path), { timeout: 5000 }).toEqual(["Projects/Pump skid.md", "Projects/Pump skid.md"]);
    // Recent, Pinned, selected are rekeyed.
    const newKey = `${LOCAL.id}:Projects/Pump skid.md`;
    const after = (await state(page)).sidebar;
    expect(after.pinned).toEqual([newKey]);
    expect(after.recent).toContain(newKey);
    expect(after.recent).not.toContain(PUMP_KEY);
    expect(after.selected).toBe(newKey);
    // The other tab saves to the new file: no "Not saved", the text arrives, it ends clean.
    const other = (await pumpTabs()).find((t) => t.id !== active)!;
    await page.getByTestId("tab").nth(other.i).click();
    await endOfNote(page);
    await page.keyboard.type(" typed in the other tab");
    await expect.poll(() => f.text(LOCAL.id, "Projects/Pump skid.md"), { timeout: 5000 }).toContain("typed in the other tab");
    await expect.poll(async () => (await state(page)).tabs.find((t) => t.id === other.id)!.dirty, { timeout: 5000 }).toBe(false);
    await expect(page.getByTestId("status-bar")).not.toContainText(/not saved/i);
    expect(await f.has(LOCAL.id, PUMP)).toBe(false);
    // The title save lands on the old path first (T5 contract: the rename question comes once that autosave has landed): exactly one write.
    // After the rename op nothing may write or create the old path again (no resurrected file, no stale tab save).
    const ops = await f.ops();
    const renameAt = ops.findIndex((o) => o.op === "rename");
    expect(renameAt).toBeGreaterThanOrEqual(0);
    const toOld = (o: { op: string; path?: string }) => (o.op === "write" || o.op === "create") && o.path === PUMP;
    expect(ops.slice(0, renameAt).filter(toOld).length).toBe(1);
    expect(ops.slice(renameAt).filter(toOld).length).toBe(0);
  });
});

test.describe("Delete flushes the open tab first (review r1 should-fix 5)", () => {
  test("text typed just before Delete is in the trashed copy, and Restore brings it back", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL.id, "Line 3 guides.md");
    await endOfNote(page);
    // Autosave waits 400 ms after the last key; Delete follows at once.
    await page.keyboard.type(" JUST-TYPED");
    await item(page, LOCAL.id, "Line 3 guides.md").focus();
    await page.keyboard.press("Delete");
    await expect(item(page, LOCAL.id, "Line 3 guides.md")).toHaveCount(0);
    await expect.poll(async () => (await f.trash(LOCAL.id)).length).toBe(1);
    const trashed = (await f.trash(LOCAL.id))[0];
    expect(await f.text(LOCAL.id, trashed)).toContain("JUST-TYPED");
    await page.getByRole("button", { name: "Trash", exact: true }).click();
    await page.getByRole("dialog", { name: "Trash" }).getByTestId("trash-item").filter({ hasText: "Line 3 guides" }).getByRole("button", { name: "Restore" }).click();
    await page.keyboard.press("Escape");
    await expect(item(page, LOCAL.id, "Line 3 guides.md")).toBeVisible();
    expect(await f.text(LOCAL.id, "Line 3 guides.md")).toContain("JUST-TYPED");
  });
});

test.describe("an edit while Share copies (review r1 must-fix 1, editor side)", () => {
  test("the transfer stops with a notice; the tab keeps the newer text and its path, and so does the source file; nothing arrives on the host", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL.id, PUMP);
    await f.holdTransfers();
    await noteRow(page, LOCAL.id, PUMP).dragTo(libHeader(page, SHARED.id));
    await page.getByTestId("confirm-dialog").getByRole("button", { name: "Share", exact: true }).click();
    await expect.poll(async () => (await f.ops()).filter((o) => o.op === "transfer").length).toBe(1);
    await endOfNote(page);
    await page.keyboard.type(" TYPED-DURING-COPY");
    await expect.poll(() => f.text(LOCAL.id, PUMP), { timeout: 5000 }).toContain("TYPED-DURING-COPY");
    await f.releaseTransfer();
    await expect(page.getByTestId("sidebar-notice")).toContainText(/changed/i);
    const s = await state(page);
    expect(s.tabs.find((t) => t.id === s.activeTab)).toMatchObject({ path: PUMP, dirty: false });
    await expect(editor(page)).toContainText("TYPED-DURING-COPY");
    expect(await f.text(LOCAL.id, PUMP)).toContain("TYPED-DURING-COPY");
    expect(await f.has(SHARED.id, "Pump skid notes.md")).toBe(false);
    await expect(item(page, LOCAL.id, PUMP)).toBeVisible();
  });
});
