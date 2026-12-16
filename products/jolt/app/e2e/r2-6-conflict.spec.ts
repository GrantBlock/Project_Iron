// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Locator, type Page } from "@playwright/test";
import { control, core } from "./fakes-control";
import { button, dialog, enter, openApp, selectRow, testDir } from "./t3-helpers";
import { openArchive, openSub } from "./t9b-helpers";
import { fakePng, sessionFixture } from "../../format/test/rawzip";

// R2-6 acceptance (Lydia, written before the app): the conflict window per prototype v2 (design/prototype/index.html, renderDlg).
// Contract: test/R2-6-CONTRACT.md. Wording, column headers (PC and time, This PC first), button order and the primary button, for a
// plain file and a .jolt. Behaviour is T3's and T9b's; one smoke check each here. The conflict is forced as in t3-conflict.spec.ts
// (page event stream blocked, a newer version put through the fake core, then an upload with the stale ifVersion).

test.afterEach(async () => {
  await control("core/start");
});
test.use({ viewport: { width: 1440, height: 900 } });

const PLAIN = "plan-notes.md";
const JOLT = "session.jolt";
const BASE = "alpha\nbeta\ngamma\n";

async function forcePlain(page: Page, prefix: string): Promise<{ win: Locator; dir: string; path: string }> {
  const dir = await testDir(prefix);
  const path = `${dir}/${PLAIN}`;
  expect((await core.put(path, BASE)).version).toBe(1);
  await page.route("**/v1/events", (r) => r.abort());
  await openApp(page);
  await enter(page, dir);
  await selectRow(page, PLAIN);
  expect((await core.put(path, "alpha\nbeta (theirs)\ngamma\n", 1)).version).toBe(2);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button(page, "Add files").click()]);
  await chooser.setFiles([{ name: PLAIN, mimeType: "text/markdown", buffer: Buffer.from("alpha (mine)\nbeta\ngamma\n") }]);
  const win = dialog(page, "Conflict");
  await expect(win).toBeVisible();
  return { win, dir, path };
}

async function forceJolt(page: Page, prefix: string): Promise<{ win: Locator; dir: string; path: string }> {
  const dir = await testDir(prefix);
  const path = `${dir}/${JOLT}`;
  expect((await core.put(path, sessionFixture())).version).toBe(1);
  await page.route("**/v1/events", (r) => r.abort());
  await openApp(page);
  await openArchive(page, dir, JOLT);
  await openSub(page, dir, JOLT, "assets");
  const theirs = sessionFixture(
    { version: 2, modified: "2026-02-01T00:00:00.000Z", items: [{ path: "assets/start.png", kind: "photo", title: "start.png", addedAt: "2026-01-01T10:00:00.000Z" }, { path: "assets/theirs.png", kind: "photo", title: "theirs.png", addedAt: "2026-02-01T00:00:00.000Z" }] },
    { "assets/theirs.png": fakePng("theirs") },
  );
  expect((await core.put(path, theirs, 1)).version).toBe(2);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button(page, "Add photos").click()]);
  await chooser.setFiles([{ name: "mine.png", mimeType: "image/png", buffer: Buffer.from(fakePng("mine")) }]);
  const win = dialog(page, "Conflict");
  await expect(win).toBeVisible();
  return { win, dir, path };
}

const buttonNames = (win: Locator): Promise<string[]> => win.getByRole("button").evaluateAll((bs) => bs.map((b) => (b.textContent ?? "").replace(/\s+/g, " ").trim()));
const head = (win: Locator, which: "mine" | "theirs"): Locator => win.getByTestId(`conflict-${which}`).locator('[data-field="head"]');
const modifiedText = (win: Locator, which: "mine" | "theirs"): Locator => win.getByTestId(`conflict-${which}`).locator('[data-field="modified"]');
const fromPc = async (win: Locator, which: "mine" | "theirs"): Promise<string> =>
  ((await win.getByTestId(`conflict-${which}`).locator('[data-field="from"]').innerText()).split(" · ")[0] ?? "").trim();

const LINE = "Both versions were saved since this PC last synced. Choose how to keep them.";
const PLAIN_NOTE = "Overwrite sends the other version to Trash.";
const JOLT_NOTE = "Update keeps the replaced version in history. Merge combines the file lists; a file changed on both is kept twice as name (pc-2).ext.";

async function checkColumns(win: Locator): Promise<void> {
  // This PC first: mine is left of theirs
  const m = await win.getByTestId("conflict-mine").boundingBox();
  const t = await win.getByTestId("conflict-theirs").boundingBox();
  expect(m && t && m.x < t.x).toBe(true);
  const mineText = (await head(win, "mine").innerText()).replace(/\s+/g, " ").trim();
  const theirsText = (await head(win, "theirs").innerText()).replace(/\s+/g, " ").trim();
  const mineTime = (await modifiedText(win, "mine").innerText()).trim();
  const theirsTime = (await modifiedText(win, "theirs").innerText()).trim();
  expect(mineTime).not.toBe("");
  expect(mineText).toBe(`This PC · ${await fromPc(win, "mine")} · ${mineTime}`);
  expect(mineText).toMatch(/^This PC · pc-1 · \S/);
  expect(theirsText).toBe(`${await fromPc(win, "theirs")} · ${theirsTime}`);
  expect(theirsText).toMatch(/^pc-[1-3] · \S/);
  expect(theirsText.startsWith("This PC")).toBe(false);
  await expect(head(win, "mine")).toHaveAttribute("data-pc", "pc-1");
  await expect(head(win, "theirs")).toHaveAttribute("data-pc", /^pc-[1-3]$/);
}

test.describe("plain file", () => {
  test("title, line, columns (This PC first, headed by PC and time), note, buttons in order, Overwrite primary", async ({ page }) => {
    const { win } = await forcePlain(page, "r26-plain");
    await expect(win.getByTestId("conflict-title")).toHaveText(`${PLAIN} changed on two PCs`);
    await expect(win.getByTestId("conflict-line")).toHaveText(LINE);
    await expect(win.getByTestId("conflict-note")).toHaveText(PLAIN_NOTE);
    await expect(win).not.toContainText("changed on another PC");
    await checkColumns(win);
    const names = await buttonNames(win);
    expect(names.filter((n) => n !== "Cancel")).toEqual(["Save as a copy", "Merge", "Overwrite"]);
    expect(names.indexOf("Cancel")).toBeLessThanOrEqual(0); // Cancel (kept from T3), when present, comes first
    expect(names).toContain("Cancel");
    await expect(win.locator("button.primary")).toHaveCount(1);
    await expect(win.getByRole("button", { name: "Overwrite", exact: true })).toHaveClass(/primary/);
  });

  test("behaviour unchanged: Cancel writes nothing", async ({ page }) => {
    const { win, path } = await forcePlain(page, "r26-plain-cancel");
    await win.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(win).toHaveCount(0);
    expect(await core.text(path)).toBe("alpha\nbeta (theirs)\ngamma\n");
    expect((await core.stat(path))?.version).toBe(2);
  });

  test("behaviour unchanged: Overwrite writes mine; the other version goes to Trash", async ({ page }) => {
    const { win, dir, path } = await forcePlain(page, "r26-plain-over");
    await win.getByRole("button", { name: "Overwrite", exact: true }).click();
    await expect(win).toHaveCount(0);
    expect(await core.text(path)).toBe("alpha (mine)\nbeta\ngamma\n");
    expect(await core.names(dir)).toEqual([PLAIN]);
  });
});

test.describe(".jolt", () => {
  test("title, line, columns (This PC first, headed by PC and time), note, Cancel / Merge / Update in order, Update primary", async ({ page }) => {
    const { win } = await forceJolt(page, "r26-jolt");
    await expect(win.getByTestId("conflict-title")).toHaveText(`${JOLT} changed on two PCs`);
    await expect(win.getByTestId("conflict-line")).toHaveText(LINE);
    await expect(win.getByTestId("conflict-note")).toHaveText(JOLT_NOTE);
    await expect(win).not.toContainText("changed on another PC");
    await checkColumns(win);
    expect(await buttonNames(win)).toEqual(["Cancel", "Merge", "Update"]);
    await expect(win.locator("button.primary")).toHaveCount(1);
    await expect(win.getByRole("button", { name: "Update", exact: true })).toHaveClass(/primary/);
  });

  test("behaviour unchanged: Cancel writes nothing", async ({ page }) => {
    const { win, path } = await forceJolt(page, "r26-jolt-act");
    await win.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(win).toHaveCount(0);
    expect((await core.stat(path))?.version).toBe(2);
  });
});
