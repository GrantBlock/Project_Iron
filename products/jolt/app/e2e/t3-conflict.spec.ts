// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Locator, type Page } from "@playwright/test";
import { control, core } from "./fakes-control";
import { button, cell, dialog, enter, moreItem, openApp, row, selectRow, testDir } from "./t3-helpers";

// T3 acceptance (Lydia, written before the app): the conflict window (SPEC "Conflicts, .jolt files and AI", ISSUES 4). Contract:
// test/T3-CONTRACT.md sections 7 and 8.
//
// HOW A 409 IS FORCED. The fake core answers 409 `conflict` when a PUT carries a stale `ifVersion`. The app sends `ifVersion` =
// the version of the item in the page's last listing of that folder (never a fresh stat), and it refreshes a listing only on
// navigation, Refresh, its own writes and the Agent's `item.changed` events. So the test blocks the page's event stream
// (`**/v1/events`), lists the folder (the file is at version 1), selects the file (the Open column reads version 1: that
// text is the merge's base), changes the file through the fake core (version 2, "another PC"), and then uploads a file of the
// same name with Add files: its PUT carries ifVersion 1 and gets the 409. "mine" is the uploaded file, "theirs" the file now in
// Shared, "baseRev" 1.

test.describe.configure({ mode: "serial" });
test.afterEach(async () => {
  await control("core/start");
});
test.use({ viewport: { width: 1440, height: 900 } });

type Bytes = string | Uint8Array;
const toBuf = (b: Bytes): Buffer => (typeof b === "string" ? Buffer.from(b) : Buffer.from(b));
const lenOf = (b: Bytes): number => toBuf(b).byteLength;

interface Forced {
  dir: string;
  path: string;
  win: Locator;
}

async function forceConflict(page: Page, o: { name: string; base: Bytes; theirs: Bytes; mine: Bytes; mime: string; text: boolean }): Promise<Forced> {
  const dir = await testDir("conf");
  const path = `${dir}/${o.name}`;
  expect((await core.put(path, o.base)).version).toBe(1);
  await page.route("**/v1/events", (r) => r.abort()); // this page learns of nothing by itself: its listing stays at version 1
  await openApp(page);
  await enter(page, dir);
  await selectRow(page, o.name);
  if (o.text) await expect(page.getByTestId("col-open")).toContainText(String(o.base).split("\n")[0]!);
  // another PC saves a new version
  expect((await core.put(path, o.theirs, 1)).version).toBe(2);
  // this PC uploads a file of the same name, from the version it knew (1)
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button(page, "Add files").click()]);
  await chooser.setFiles([{ name: o.name, mimeType: o.mime, buffer: toBuf(o.mine) }]);
  const win = dialog(page, "Conflict");
  await expect(win).toBeVisible();
  return { dir, path, win };
}

const panel = (win: Locator, which: "mine" | "theirs"): Locator => win.getByTestId(`conflict-${which}`);
const field = (win: Locator, which: "mine" | "theirs", f: "name" | "size" | "modified" | "from"): Locator => panel(win, which).locator(`[data-field="${f}"]`);

const TEXT_BASE = "alpha\nbeta\ngamma\ndelta\nepsilon\n";

test("the window shows both versions: name, size, modified, From, and a text diff for a text file", async ({ page }) => {
  const mine = "alpha (mine)\nbeta\ngamma\ndelta\nepsilon\n";
  const theirs = "alpha\nbeta\ngamma\ndelta (theirs)\nepsilon\nzeta\n";
  const { win, path } = await forceConflict(page, { name: "note.md", base: TEXT_BASE, theirs, mine, mime: "text/markdown", text: true });

  await expect(win).toContainText(/note\.md/);
  for (const which of ["mine", "theirs"] as const) {
    await expect(panel(win, which)).toBeVisible();
    await expect(field(win, which, "name")).toHaveText("note.md");
    await expect(field(win, which, "modified")).not.toHaveText("");
    expect(Number.isNaN(Date.parse((await field(win, which, "modified").getAttribute("data-iso")) ?? ""))).toBe(false);
    await expect(field(win, which, "from")).toHaveText(/^pc-[1-3] · \S/);
  }
  await expect(field(win, "mine", "size")).toHaveAttribute("data-bytes", String(lenOf(mine)));
  await expect(field(win, "theirs", "size")).toHaveAttribute("data-bytes", String(lenOf(theirs)));
  await expect(field(win, "mine", "from")).toHaveText("pc-1 · Jolt"); // this PC, this app
  // the three buttons, and Cancel; nothing is written yet
  for (const name of ["Save as a copy", "Merge", "Overwrite", "Cancel"]) await expect(win.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(win.getByRole("button", { name: "Merge", exact: true })).toBeEnabled();
  await expect(win.getByTestId("conflict-merge-reason")).toHaveCount(0);
  const diff = win.getByTestId("conflict-diff");
  await expect(diff).toBeVisible();
  await expect(diff).toContainText("alpha (mine)");
  await expect(diff).toContainText("delta (theirs)");
  expect(await core.text(path)).toBe(theirs);
  expect((await core.stat(path))?.version).toBe(2);
});

test("Cancel closes the window and changes nothing", async ({ page }) => {
  const { win, dir, path } = await forceConflict(page, { name: "note.md", base: TEXT_BASE, theirs: "theirs\n", mine: "mine\n", mime: "text/markdown", text: true });
  await win.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(win).toHaveCount(0);
  expect(await core.text(path)).toBe("theirs\n");
  expect((await core.stat(path))?.version).toBe(2);
  expect(await core.names(dir)).toEqual(["note.md"]);
});

test("Save as a copy writes `name (pc-1).ext` with my version and leaves the other version where it is", async ({ page }) => {
  const mine = "mine only\n";
  const theirs = "theirs only\n";
  const { win, dir, path } = await forceConflict(page, { name: "note.md", base: TEXT_BASE, theirs, mine, mime: "text/markdown", text: true });
  await win.getByRole("button", { name: "Save as a copy", exact: true }).click();
  await expect(win).toHaveCount(0);
  expect((await core.names(dir)).sort()).toEqual(["note (pc-1).md", "note.md"]);
  expect(await core.text(`${dir}/note (pc-1).md`)).toBe(mine);
  expect(await core.text(path)).toBe(theirs);
  expect((await core.stat(path))?.version).toBe(2); // untouched
  await expect(row(page, "note (pc-1).md")).toBeVisible({ timeout: 5000 });
  await expect(row(page, "note.md")).toBeVisible();
});

test("Merge writes the three-way merge of a text file; changes in different places both stay, no markers", async ({ page }) => {
  const mine = "alpha (mine)\nbeta\ngamma\ndelta\nepsilon\n";
  const theirs = "alpha\nbeta\ngamma\ndelta (theirs)\nepsilon\n";
  const { win, dir, path } = await forceConflict(page, { name: "note.md", base: TEXT_BASE, theirs, mine, mime: "text/markdown", text: true });
  await win.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(win).toHaveCount(0);
  expect(await core.text(path)).toBe("alpha (mine)\nbeta\ngamma\ndelta (theirs)\nepsilon\n");
  expect((await core.stat(path))?.version).toBeGreaterThan(2);
  expect(await core.names(dir)).toEqual(["note.md"]); // no copy
});

test("Merge keeps conflict markers when both sides changed the same line (ISSUES 4)", async ({ page }) => {
  const mine = "alpha\nbeta mine\ngamma\ndelta\nepsilon\n";
  const theirs = "alpha\nbeta theirs\ngamma\ndelta\nepsilon\n";
  const { win, path } = await forceConflict(page, { name: "note.md", base: TEXT_BASE, theirs, mine, mime: "text/markdown", text: true });
  await win.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(win).toHaveCount(0);
  const text = await core.text(path);
  expect(text).toMatch(/^alpha\n<<<<<<< .*\nbeta mine\n=======\nbeta theirs\n>>>>>>> .*\ngamma\ndelta\nepsilon\n$/);
  expect((await core.stat(path))?.version).toBeGreaterThan(2);
});

test("Overwrite writes my version and the other version goes to Trash, from where it can be restored", async ({ page }) => {
  const mine = "mine wins\n";
  const theirs = "theirs goes to trash\n";
  const { win, dir, path } = await forceConflict(page, { name: "note.md", base: TEXT_BASE, theirs, mine, mime: "text/markdown", text: true });
  await win.getByRole("button", { name: "Overwrite", exact: true }).click();
  await expect(win).toHaveCount(0);
  expect(await core.text(path)).toBe(mine);
  expect(await core.names(dir)).toEqual(["note.md"]);

  // the other version is in Trash: the Trash window lists it...
  await moreItem(page, "Restore from Trash");
  const trash = dialog(page, "Trash");
  const entry = trash.locator("[data-trash-id]").filter({ hasText: "note.md" });
  await expect(entry).toHaveCount(1);
  const id = (await entry.getAttribute("data-trash-id"))!;
  await page.keyboard.press("Escape");
  // ...and the core really holds it: put mine out of the way and restore it
  await core.move(path, `${dir}/mine-moved.md`);
  expect(await core.restore(id)).toBe(200);
  expect(await core.text(path)).toBe(theirs);
});

test("a binary file: Merge is disabled with a reason, no diff; Save as a copy writes my bytes exactly", async ({ page }) => {
  const base = new Uint8Array([137, 80, 78, 71, 0, 1, 2, 3, 4, 5]);
  const theirs = new Uint8Array([137, 80, 78, 71, 0, 9, 9, 9]);
  const mine = new Uint8Array([137, 80, 78, 71, 0, 7, 7, 7, 7, 7, 7]);
  const { win, dir } = await forceConflict(page, { name: "pic.png", base, theirs, mine, mime: "image/png", text: false });
  const merge = win.getByRole("button", { name: "Merge", exact: true });
  await expect(merge).toBeVisible();
  await expect(merge).toBeDisabled();
  await expect(win.getByTestId("conflict-merge-reason")).toContainText(/binary/i);
  await expect(win.getByTestId("conflict-diff")).toHaveCount(0);
  await expect(win.getByRole("button", { name: "Save as a copy", exact: true })).toBeEnabled();
  await expect(win.getByRole("button", { name: "Overwrite", exact: true })).toBeEnabled();
  await expect(field(win, "mine", "size")).toHaveAttribute("data-bytes", String(mine.byteLength));
  await win.getByRole("button", { name: "Save as a copy", exact: true }).click();
  await expect(win).toHaveCount(0);
  expect(Array.from(await core.bytes(`${dir}/pic (pc-1).png`))).toEqual(Array.from(mine));
  expect(Array.from(await core.bytes(`${dir}/pic.png`))).toEqual(Array.from(theirs));
});

test("an upload of a new name opens no conflict window", async ({ page }) => {
  const dir = await testDir("noconf");
  await core.put(`${dir}/existing.txt`, "v1\n");
  await openApp(page);
  await enter(page, dir);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button(page, "Add files").click()]);
  await chooser.setFiles([{ name: "brand-new.txt", mimeType: "text/plain", buffer: Buffer.from("new\n") }]);
  await expect(cell(row(page, "brand-new.txt"), "name")).toBeVisible();
  await expect(dialog(page, "Conflict")).toHaveCount(0);
  expect(await core.text(`${dir}/brand-new.txt`)).toBe("new\n");
});
