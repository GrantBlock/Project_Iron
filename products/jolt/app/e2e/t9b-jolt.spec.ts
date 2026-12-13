// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Locator, type Page } from "@playwright/test";
import { control, core } from "./fakes-control";
import { button, cell, dialog, enter, moreItem, openApp, row, selectRow, stateOf, testDir } from "./t3-helpers";
import { archiveNote, archiveOf, at, goTo, listed, listItems, openArchive, openSub, readCoreJolt } from "./t9b-helpers";
import { fakePng, joltFixture, manifestFrom, sessionFixture, text, unzip, zip } from "../../format/test/rawzip";

// T9b acceptance (Lydia, written before the app): .jolt and .zip open like folders in Shared, Add photos / Add snip write into an
// app-session .jolt, a stale save opens the .jolt conflict window (Update / Merge). Contract: test/T9b-CONTRACT.md. The prototype
// has no .jolt view, so there is no reference spec. Fixtures are made by the tests' own zip writer (format/test/rawzip.ts).
//
// HOW A 409 IS FORCED (as e2e/t3-conflict.spec.ts): the page's event stream is blocked, so it learns of nothing by itself. The test
// opens the .jolt (the page reads its bytes at version 1), puts a NEWER version on the fake core ("another PC", version 2), and
// only then clicks Add photos: the page saves with ifVersion = 1 and gets 409.

test.describe.configure({ mode: "serial" });
test.afterEach(async () => {
  await control("core/start");
});
test.use({ viewport: { width: 1440, height: 900 } });

const NAME = "session.jolt";
const FIXTURE_MODIFIED = "2026-01-01T10:00:00.000Z";

async function setup(dirPrefix: string, bytes: Uint8Array = sessionFixture(), name = NAME): Promise<{ dir: string; path: string }> {
  const dir = await testDir(dirPrefix);
  const path = `${dir}/${name}`;
  expect((await core.put(path, bytes)).version).toBe(1);
  return { dir, path };
}

const chooseFiles = async (page: Page, buttonName: string, picked: { name: string; bytes: Uint8Array }[]): Promise<{ multiple: boolean }> => {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button(page, buttonName).click()]);
  const multiple = chooser.isMultiple();
  await chooser.setFiles(picked.map((p) => ({ name: p.name, mimeType: "image/png", buffer: Buffer.from(p.bytes) })));
  return { multiple };
};

const WRITE_BUTTONS = [/^New/, /^Add files$/, /^Cut$/, /^Paste$/, /^Rename$/, /^Share to Netting$/, /^Delete$/];

test.describe("Item format and MIME", () => {
  test("a .jolt in a list is format jolt with the MIME application/vnd.netting.jolt+zip; a .zip and a .txt are plain", async ({ page }) => {
    const dir = await testDir("t9b-fmt");
    await core.put(`${dir}/a.jolt`, sessionFixture());
    await core.put(`${dir}/b.zip`, zip([{ path: "x.txt", data: "x" }]));
    await core.put(`${dir}/c.txt`, "c\n");
    const items = Object.fromEntries((await listItems(dir)).map((i) => [i.name, i]));
    expect(items["a.jolt"]).toMatchObject({ format: "jolt", mime: "application/vnd.netting.jolt+zip" });
    expect(items["b.zip"]!.format).toBe("plain");
    expect(items["c.txt"]!.format).toBe("plain");

    // the app reads the same Items: the row carries them (test contract) and the Type column says what it is
    await openApp(page);
    await enter(page, dir);
    const jolt = row(page, "a.jolt");
    await expect(jolt).toHaveAttribute("data-format", "jolt");
    await expect(jolt).toHaveAttribute("data-mime", "application/vnd.netting.jolt+zip");
    await expect(cell(jolt, "type")).toHaveText("Jolt file");
    await expect(row(page, "b.zip")).toHaveAttribute("data-format", "plain");
    await expect(cell(row(page, "b.zip"), "type")).toHaveText("Zip file");
    await expect(row(page, "c.txt")).toHaveAttribute("data-format", "plain");
    // no archive controls in an ordinary folder
    await expect(button(page, "Add photos")).toHaveCount(0);
    await expect(button(page, "Add snip")).toHaveCount(0);
    expect(await archiveOf(page)).toBeNull();
  });
});

test.describe("opening as a folder", () => {
  test("an app-session .jolt opens on a click: address bar, root listing, content/ and assets/, Up", async ({ page }) => {
    const { dir } = await setup("t9b-open");
    const dirName = dir.slice(1);
    await openApp(page);
    await openArchive(page, dir, NAME);

    // the address bar: scheme, the Shared folder, the .jolt as a folder; the last one is the folder in front and disabled
    const segs = page.getByTestId("address-path").getByRole("button");
    await expect(segs).toHaveText(["netting://shared/", dirName, NAME]);
    await expect(segs.last()).toBeDisabled();
    await expect(page.getByTestId("address-title")).toHaveText(NAME);
    expect(await archiveOf(page)).toEqual({ path: `${dir}/${NAME}`, kind: "app-session", writable: true });

    // the root of the archive: its layout folders (and manifest.json, preview/ when there is one)
    const root = await listed(page);
    expect(root).toEqual(expect.arrayContaining(["assets", "content"]));
    await expect(cell(row(page, "content"), "type")).toHaveText("File folder");
    await expect(cell(row(page, "assets"), "type")).toHaveText("File folder");

    // content/ then ...
    await openSub(page, dir, NAME, "content");
    await expect(page.getByTestId("address-path").getByRole("button")).toHaveText(["netting://shared/", dirName, NAME, "content"]);
    await expect(page.getByTestId("address-title")).toHaveText("content");
    expect((await listed(page)).sort()).toEqual(["notes.md", "plan.md"]);
    await expect(cell(row(page, "notes.md"), "type")).not.toHaveText("File folder");
    await expect(cell(row(page, "notes.md"), "size")).not.toHaveText("");

    // a file of the archive selects (it never opens) and the Open column shows its text
    await selectRow(page, "notes.md");
    await expect(page.getByTestId("col-open")).toContainText("synthetic session notes");

    // Up goes to the archive root, Up again to the Shared folder with the .jolt row in it
    await page.getByRole("button", { name: "Up one level" }).click();
    await expect.poll(async () => (await stateOf(page)).activePath).toBe(at(dir, NAME));
    await openSub(page, dir, NAME, "assets");
    expect((await listed(page)).sort()).toEqual(["start.png"]);
    await page.getByRole("button", { name: "Up one level" }).click();
    await page.getByRole("button", { name: "Up one level" }).click();
    await expect.poll(async () => (await stateOf(page)).activePath).toBe(at(dir));
    await expect(row(page, NAME)).toBeVisible();
    expect(await archiveOf(page)).toBeNull();
  });

  test("Back and the address-bar segments work inside an archive", async ({ page }) => {
    const { dir } = await setup("t9b-nav");
    await openApp(page);
    await openArchive(page, dir, NAME);
    await openSub(page, dir, NAME, "content");
    await page.getByRole("button", { name: "Back" }).click();
    await expect.poll(async () => (await stateOf(page)).activePath).toBe(at(dir, NAME));
    await page.getByRole("button", { name: "Forward" }).click();
    await expect.poll(async () => (await stateOf(page)).activePath).toBe(at(dir, NAME, "content"));
    await goTo(page, NAME, at(dir, NAME));
    await expect(page.getByTestId("address-title")).toHaveText(NAME);
  });

  test("an image of assets/ shows as an image in the Open column", async ({ page }) => {
    const { dir } = await setup("t9b-img");
    await openApp(page);
    await openArchive(page, dir, NAME);
    await openSub(page, dir, NAME, "assets");
    await selectRow(page, "start.png");
    await expect(page.getByTestId("col-open").locator("img")).toBeVisible();
  });

  test("a plain .zip opens as a generic, read-only folder: its own top-level entries, a read-only note, writes disabled with a reason", async ({ page }) => {
    const plain = zip([{ path: "docs/readme.txt", data: "hello zip\n" }, { path: "pics/a.png", data: fakePng("a") }, { path: "top.txt", data: "t\n" }]);
    const { dir } = await setup("t9b-zip", plain, "plain.zip");
    await openApp(page);
    await openArchive(page, dir, "plain.zip");
    expect(await archiveOf(page)).toEqual({ path: `${dir}/plain.zip`, kind: "generic", writable: false });

    expect((await listed(page)).sort()).toEqual(["docs", "pics", "top.txt"]); // no layout folders are invented
    await expect(cell(row(page, "docs"), "type")).toHaveText("File folder");
    await openSub(page, dir, "plain.zip", "docs");
    expect(await listed(page)).toEqual(["readme.txt"]);
    await selectRow(page, "readme.txt");
    await expect(page.getByTestId("col-open")).toContainText("hello zip");
    await page.getByRole("button", { name: "Up one level" }).click();

    const note = archiveNote(page);
    await expect(note).toBeVisible();
    await expect(note).toHaveAttribute("data-kind", "generic");
    await expect(note).toHaveAttribute("data-writable", "false");
    await expect(note).toContainText(/read-only/i);
    for (const name of WRITE_BUTTONS) {
      const b = button(page, name);
      await expect(b).toBeDisabled();
      await expect(b).toHaveAttribute("title", /read-only/i);
    }
    await expect(button(page, "Add photos")).toHaveCount(0);
    await expect(button(page, "Add snip")).toHaveCount(0);
    // nothing leaves the page as a write while it is browsed, whatever is pressed
    const writes: string[] = [];
    page.on("request", (r) => {
      if (!["GET", "HEAD", "OPTIONS"].includes(r.method())) writes.push(`${r.method()} ${r.url()}`);
    });
    await page.keyboard.press("Delete");
    await page.keyboard.press("F2");
    await page.waitForTimeout(300);
    expect(writes).toEqual([]);
    expect(unzip(await core.bytes(`${dir}/plain.zip`)).size).toBe(3);
  });

  test("a .jolt without ownerApp is generic and read-only too; an invalid manifest.json makes it a plain zip", async ({ page }) => {
    const generic = joltFixture({ title: "Loose pack" }, { "content/a.txt": "a\n", "assets/p.png": fakePng("p") });
    const broken = zip([{ path: "manifest.json", data: "{ not json" }, { path: "content/b.txt", data: "b\n" }]);
    const dir = await testDir("t9b-gen");
    await core.put(`${dir}/loose.jolt`, generic);
    await core.put(`${dir}/broken.jolt`, broken);
    await openApp(page);
    await openArchive(page, dir, "loose.jolt");
    expect(await archiveOf(page)).toEqual({ path: `${dir}/loose.jolt`, kind: "generic", writable: false });
    await expect(archiveNote(page)).toContainText(/read-only/i);
    await expect(button(page, "Add photos")).toHaveCount(0);
    expect(await listed(page)).toEqual(expect.arrayContaining(["assets", "content"]));
    await goTo(page, dir.slice(1), at(dir));
    await cell(row(page, "broken.jolt"), "name").click();
    await expect.poll(async () => (await stateOf(page)).activePath).toBe(at(dir, "broken.jolt"));
    expect(await archiveOf(page)).toEqual({ path: `${dir}/broken.jolt`, kind: "generic", writable: false });
    expect(await listed(page)).toEqual(expect.arrayContaining(["manifest.json", "content"]));
  });

  test("a zip that is refused (a ../ path) shows a role=alert and stays in the folder; nothing opens", async ({ page }) => {
    const slip = zip([{ path: "../evil.txt", data: "x" }, { path: "ok.txt", data: "ok" }]);
    const { dir } = await setup("t9b-slip", slip, "slip.zip");
    await openApp(page);
    await enter(page, dir);
    await cell(row(page, "slip.zip"), "name").click();
    await expect(page.getByRole("alert")).toContainText(/unsafe|not a valid|refused|can't open|cannot open/i);
    expect((await stateOf(page)).activePath).toBe(at(dir));
    expect(await archiveOf(page)).toBeNull();
  });
});

test.describe("Add photos and Add snip", () => {
  test("Add photos: the photos are in assets/ and in manifest.items of the bytes on the fake core; saved with ifVersion; old entries untouched", async ({ page }) => {
    const { dir, path } = await setup("t9b-add");
    const before = await readCoreJolt(path);
    const puts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "PUT") puts.push(r.url());
    });
    await openApp(page);
    await openArchive(page, dir, NAME);
    await expect(archiveNote(page)).toHaveAttribute("data-writable", "true");
    await expect(button(page, "Add photos")).toBeEnabled();
    await expect(button(page, "Add snip")).toBeEnabled();

    const beach = fakePng("beach");
    const dune = fakePng("dune");
    const { multiple } = await chooseFiles(page, "Add photos", [{ name: "beach.png", bytes: beach }, { name: "dune.png", bytes: dune }]);
    expect(multiple).toBe(true);

    await expect.poll(async () => (await core.stat(path))?.version).toBe(2);
    const after = await readCoreJolt(path);
    expect(after.names).toEqual([...before.names, "assets/beach.png", "assets/dune.png"].sort());
    expect(Array.from(after.files.get("assets/beach.png")!)).toEqual(Array.from(beach));
    expect(Array.from(after.files.get("assets/dune.png")!)).toEqual(Array.from(dune));
    for (const p of before.names) expect(Array.from(after.files.get(p)!)).toEqual(Array.from(before.files.get(p)!));
    const m = after.manifest;
    expect(m.items.filter((i) => i.path.startsWith("assets/")).map((i) => [i.path, i.kind])).toEqual([
      ["assets/start.png", "photo"],
      ["assets/beach.png", "photo"],
      ["assets/dune.png", "photo"],
    ]);
    expect(m.version).toBe(before.manifest.version + 1);
    expect(Date.parse(m.modified)).toBeGreaterThan(Date.parse(before.manifest.modified));
    expect(Date.parse(m.modified)).toBeLessThanOrEqual(Date.now() + 5000);
    expect(m).toMatchObject({ id: before.manifest.id, ownerApp: "collide", created: before.manifest.created, sourceDevice: before.manifest.sourceDevice });

    // it was saved with ifVersion = the version the page had (1), in one PUT
    const jolts = puts.filter((u) => decodeURIComponent(u).includes(`/${NAME}`));
    expect(jolts).toHaveLength(1);
    expect(new URL(jolts[0]!).searchParams.get("ifVersion")).toBe("1");

    // the view shows them without a reload
    await openSub(page, dir, NAME, "assets");
    await expect.poll(async () => (await listed(page)).sort()).toEqual(["beach.png", "dune.png", "start.png"]);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(dialog(page, "Conflict")).toHaveCount(0);
  });

  test("Add snip takes one image file (A, Run 1) and records it as a snip; a second photo of the same name becomes `name (2).ext`", async ({ page }) => {
    const { dir, path } = await setup("t9b-snip");
    await openApp(page);
    await openArchive(page, dir, NAME);
    const snip = fakePng("snip1");
    const { multiple } = await chooseFiles(page, "Add snip", [{ name: "snip.png", bytes: snip }]);
    expect(multiple).toBe(false);
    await expect.poll(async () => (await core.stat(path))?.version).toBe(2);
    let j = await readCoreJolt(path);
    expect(Array.from(j.files.get("assets/snip.png")!)).toEqual(Array.from(snip));
    expect(j.manifest.items.find((i) => i.path === "assets/snip.png")).toMatchObject({ kind: "snip" });

    // the same name again: the first is not replaced
    const again = fakePng("snip2");
    await chooseFiles(page, "Add snip", [{ name: "snip.png", bytes: again }]);
    await expect.poll(async () => (await core.stat(path))?.version).toBe(3);
    j = await readCoreJolt(path);
    expect(Array.from(j.files.get("assets/snip.png")!)).toEqual(Array.from(snip));
    expect(Array.from(j.files.get("assets/snip (2).png")!)).toEqual(Array.from(again));
    expect(j.manifest.items.map((i) => i.path)).toEqual(["assets/start.png", "assets/snip.png", "assets/snip (2).png"]);
    expect(j.manifest.version).toBe(3);
  });

  // review r1 (3): the app caps a batch: at most 20 files (A), and the archive's total must stay within DEFAULT_LIMITS.
  test("Add photos with a batch over the cap (21 files) shows an alert and PUTs nothing", async ({ page }) => {
    const { dir, path } = await setup("t9b-cap");
    const puts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "PUT") puts.push(r.url());
    });
    await openApp(page);
    await openArchive(page, dir, NAME);
    await chooseFiles(page, "Add photos", Array.from({ length: 21 }, (_, i) => ({ name: `p${i}.png`, bytes: fakePng(`p${i}`) })));
    await expect(page.getByRole("alert")).toBeVisible();
    await page.waitForTimeout(300);
    expect(puts).toEqual([]);
    expect((await core.stat(path))?.version).toBe(1);
    expect(await archiveOf(page)).toMatchObject({ writable: true });
    // exactly 20 is fine
    await chooseFiles(page, "Add photos", Array.from({ length: 20 }, (_, i) => ({ name: `q${i}.png`, bytes: fakePng(`q${i}`) })));
    await expect.poll(async () => (await core.stat(path))?.version).toBe(2);
    expect((await readCoreJolt(path)).names.filter((n) => n.startsWith("assets/q"))).toHaveLength(20);
  });

  test("a frag session is writable too; photos go to assets/ whatever the owner", async ({ page }) => {
    const { dir, path } = await setup("t9b-frag", sessionFixture({ ownerApp: "frag", sessionRef: "talk-1" }));
    await openApp(page);
    await openArchive(page, dir, NAME);
    expect(await archiveOf(page)).toMatchObject({ kind: "app-session", writable: true });
    await chooseFiles(page, "Add photos", [{ name: "f.png", bytes: fakePng("f") }]);
    await expect.poll(async () => (await readCoreJolt(path)).names).toContain("assets/f.png");
    expect((await readCoreJolt(path)).manifest).toMatchObject({ ownerApp: "frag", sessionRef: "talk-1" });
  });

  test("while the core is unreachable Add photos and Add snip are disabled and nothing is written (T3 offline rule)", async ({ page }) => {
    const { dir, path } = await setup("t9b-off");
    await openApp(page);
    await openArchive(page, dir, NAME);
    await control("core/stop");
    await expect(page.getByTestId("col-files")).toHaveAttribute("data-stale", "true", { timeout: 10_000 });
    await expect(button(page, "Add photos")).toBeDisabled();
    await expect(button(page, "Add snip")).toBeDisabled();
    await control("core/start");
    await expect(page.getByTestId("col-files")).toHaveAttribute("data-stale", "false", { timeout: 10_000 });
    await expect(button(page, "Add photos")).toBeEnabled();
    expect((await core.stat(path))?.version).toBe(1);
  });
});

// ---- the .jolt conflict window ----

interface Forced {
  dir: string;
  path: string;
  win: Locator;
  baseBytes: Uint8Array;
  theirsBytes: Uint8Array;
  mineName: string;
  mineBytes: Uint8Array;
}

/** theirs: what "another PC" saved as version 2 (built from the same session). */
async function forceJoltConflict(page: Page, o: { prefix: string; theirs: Uint8Array; mine?: { name: string; bytes: Uint8Array } }): Promise<Forced> {
  const baseBytes = sessionFixture();
  const { dir, path } = await setup(o.prefix, baseBytes);
  await page.route("**/v1/events", (r) => r.abort());
  await openApp(page);
  await openArchive(page, dir, NAME);
  await openSub(page, dir, NAME, "assets"); // the page has read the bytes at version 1
  expect((await core.put(path, o.theirs, 1)).version).toBe(2);
  const mine = o.mine ?? { name: "mine.png", bytes: fakePng("mine") };
  await chooseFiles(page, "Add photos", [mine]);
  const win = dialog(page, "Conflict");
  await expect(win).toBeVisible();
  return { dir, path, win, baseBytes, theirsBytes: o.theirs, mineName: mine.name, mineBytes: mine.bytes };
}

/** theirs = the same session with `assets/theirs.png` added, version 2, modified `modified`. */
const theirsWith = (modified: string, extra: Record<string, Uint8Array> = { "assets/theirs.png": fakePng("theirs") }): Uint8Array =>
  sessionFixture(
    { version: 2, modified, items: [{ path: "assets/start.png", kind: "photo", title: "start.png", addedAt: FIXTURE_MODIFIED }, ...Object.keys(extra).map((p) => ({ path: p, kind: "photo", title: p.split("/").pop()!, addedAt: modified }))] },
    extra,
  );

const panel = (win: Locator, which: "mine" | "theirs"): Locator => win.getByTestId(`conflict-${which}`);

test.describe("a .jolt conflict: Update / Merge", () => {
  test("the window offers Update, Merge and Cancel only (no Save as a copy, no Overwrite); both versions are shown; Cancel writes nothing", async ({ page }) => {
    const theirs = theirsWith("2026-02-01T00:00:00.000Z");
    const { win, path } = await forceJoltConflict(page, { prefix: "t9b-win", theirs });
    await expect(win).toContainText(new RegExp(NAME.replace(".", "\\.")));
    for (const name of ["Update", "Merge", "Cancel"]) await expect(win.getByRole("button", { name, exact: true })).toBeEnabled();
    for (const name of ["Save as a copy", "Overwrite"]) await expect(win.getByRole("button", { name, exact: true })).toHaveCount(0);
    for (const which of ["mine", "theirs"] as const) {
      await expect(panel(win, which).locator('[data-field="name"]')).toHaveText(NAME);
      expect(Number.isNaN(Date.parse((await panel(win, which).locator('[data-field="modified"]').getAttribute("data-iso")) ?? ""))).toBe(false);
      await expect(panel(win, which).locator('[data-field="from"]')).toHaveText(/^pc-[1-3] · \S/);
    }
    await expect(panel(win, "theirs").locator('[data-field="size"]')).toHaveAttribute("data-bytes", String(theirs.byteLength));
    await expect(win.getByTestId("conflict-diff")).toHaveCount(0); // a zip has no text diff
    await win.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(win).toHaveCount(0);
    expect(Array.from(await core.bytes(path))).toEqual(Array.from(theirs));
    expect((await core.stat(path))?.version).toBe(2);
  });

  test("Update, my version is newer (manifest.modified): mine is written (create-only), the replaced version goes to Trash and can be restored", async ({ page }) => {
    const theirs = theirsWith("2026-02-01T00:00:00.000Z"); // older than the photo added now
    const { win, path, dir, mineBytes } = await forceJoltConflict(page, { prefix: "t9b-upd-mine", theirs });
    await win.getByRole("button", { name: "Update", exact: true }).click();
    await expect(win).toHaveCount(0);

    // UPDATED T10 (flake: 404 between Trash and create-only write, ISSUES 27): the path is briefly absent; a throwing poll callback is not retried
    await expect.poll(async () => (await readCoreJolt(path).catch(() => null))?.names ?? []).toContain("assets/mine.png");
    const now = await readCoreJolt(path);
    expect(now.names).toEqual(["assets/mine.png", "assets/start.png", "content/notes.md", "content/plan.md"]); // theirs.png is gone: newest wins, no merge
    expect(Array.from(now.files.get("assets/mine.png")!)).toEqual(Array.from(mineBytes));
    expect(now.manifest.items.map((i) => i.path)).toEqual(["assets/start.png", "assets/mine.png"]);

    // the replaced (their) version is in Trash (A: the fake has no history store)
    await goTo(page, dir.slice(1), at(dir));
    await moreItem(page, /Restore from Trash/);
    const trash = dialog(page, "Trash");
    const entry = trash.locator("[data-trash-id]").filter({ hasText: NAME });
    await expect(entry).toHaveCount(1);
    const id = (await entry.getAttribute("data-trash-id"))!;
    await page.keyboard.press("Escape");
    await core.move(path, `${dir}/mine-moved.jolt`);
    expect(await core.restore(id)).toBe(200);
    expect(Array.from(await core.bytes(path))).toEqual(Array.from(theirs));
  });

  // UPDATED T9b r1 (Planner: replaced version kept, Grant's Update rule): when theirs is newer, MY version goes to Trash instead of being dropped.
  test("Update, their version is newer (manifest.modified): the core keeps theirs untouched, MY version goes to Trash (restorable), the view shows theirs", async ({ page }) => {
    const theirs = theirsWith("2099-01-01T00:00:00.000Z");
    const { win, path, dir, mineName } = await forceJoltConflict(page, { prefix: "t9b-upd-theirs", theirs });
    await win.getByRole("button", { name: "Update", exact: true }).click();
    await expect(win).toHaveCount(0);

    const now = await readCoreJolt(path);
    expect(Array.from(now.bytes)).toEqual(Array.from(theirs));
    expect((await core.stat(path))?.version).toBe(2); // the path itself is not written
    expect(now.names).not.toContain(`assets/${mineName}`);
    await expect.poll(async () => (await listed(page)).sort()).toEqual(["start.png", "theirs.png"]);

    // my version is in Trash: a trashed copy (name is the Coder's choice (A), it contains "session"), restorable through the core
    await goTo(page, dir.slice(1), at(dir));
    await moreItem(page, /Restore from Trash/);
    const entry = dialog(page, "Trash").locator("[data-trash-id]").filter({ hasText: /session/ });
    await expect(entry).toHaveCount(1);
    const id = (await entry.getAttribute("data-trash-id"))!;
    await page.keyboard.press("Escape");
    expect(await core.restore(id)).toBe(200);
    const restored = (await core.names(dir)).filter((n) => n.endsWith(".jolt") && n !== NAME);
    expect(restored).toHaveLength(1);
    const mine = await readCoreJolt(`${dir}/${restored[0]}`);
    expect(mine.names).toContain(`assets/${mineName}`);
    expect(mine.names).not.toContain("assets/theirs.png");
  });

  // UPDATED T9b r1: "mine is newer" writes create-only. If another PC creates the path between the Trash and my write, nothing is overwritten and the window reopens.
  test("Update, my version is newer: the write after the Trash is create-only; a file that appears at the path in between is not overwritten and the Conflict window reopens", async ({ page }) => {
    const theirs = theirsWith("2026-02-01T00:00:00.000Z");
    const { win, path, dir } = await forceJoltConflict(page, { prefix: "t9b-upd-race", theirs });
    const other = sessionFixture({ version: 7, modified: "2026-05-05T00:00:00.000Z" }, { "assets/other-pc.png": fakePng("other-pc") });
    let raced = false;
    await page.route("**/v1/**/fs/trash", async (route) => {
      const res = await route.fetch();
      if (!raced) {
        raced = true;
        await core.put(path, other); // another PC creates the path right after the Trash call
      }
      await route.fulfill({ response: res });
    });
    await win.getByRole("button", { name: "Update", exact: true }).click();
    await expect(dialog(page, "Conflict")).toBeVisible(); // the window is back (or never left)
    expect(raced).toBe(true);
    expect(Array.from(await core.bytes(path))).toEqual(Array.from(other)); // not overwritten
    await dialog(page, "Conflict").getByRole("button", { name: "Cancel", exact: true }).click();
    expect(Array.from(await core.bytes(path))).toEqual(Array.from(other));
    expect(dir).toBeTruthy();
  });

  test("Merge: both file lists are combined, manifest items are the union, version = higher + 1, saved over their version", async ({ page }) => {
    const theirs = theirsWith("2026-02-01T00:00:00.000Z");
    const { win, path, mineBytes } = await forceJoltConflict(page, { prefix: "t9b-merge", theirs });
    await win.getByRole("button", { name: "Merge", exact: true }).click();
    await expect(win).toHaveCount(0);

    await expect.poll(async () => (await core.stat(path))?.version).toBe(3); // PUT with ifVersion = 2 (theirs), not a new file
    const now = await readCoreJolt(path);
    expect(now.names).toEqual(["assets/mine.png", "assets/start.png", "assets/theirs.png", "content/notes.md", "content/plan.md"]);
    expect(Array.from(now.files.get("assets/mine.png")!)).toEqual(Array.from(mineBytes));
    expect(Array.from(now.files.get("assets/theirs.png")!)).toEqual(Array.from(fakePng("theirs")));
    expect(now.manifest.items.map((i) => i.path).sort()).toEqual(["assets/mine.png", "assets/start.png", "assets/theirs.png"]);
    expect(now.manifest.version).toBe(3); // mine 2 (1 + the add), theirs 2 -> 3
    expect(Date.parse(now.manifest.modified)).toBeGreaterThanOrEqual(Date.parse("2026-02-01T00:00:00.000Z"));
    expect(now.manifest.id).toBe(manifestFrom(theirs).id);
    // the page shows the merge
    await expect.poll(async () => (await listed(page)).sort()).toEqual(["mine.png", "start.png", "theirs.png"]);
  });

  test("Merge: the same path added on both sides with different bytes is kept twice, theirs as `name (pc-1).ext` (their device here is pc-1)", async ({ page }) => {
    const theirShot = fakePng("their-shot");
    const myShot = fakePng("my-shot");
    const theirs = theirsWith("2026-02-01T00:00:00.000Z", { "assets/shot.png": theirShot });
    const { win, path } = await forceJoltConflict(page, { prefix: "t9b-merge2", theirs, mine: { name: "shot.png", bytes: myShot } });
    await win.getByRole("button", { name: "Merge", exact: true }).click();
    await expect(win).toHaveCount(0);

    await expect.poll(async () => (await core.stat(path))?.version).toBe(3);
    const now = await readCoreJolt(path);
    expect(now.names).toEqual(["assets/shot (pc-1).png", "assets/shot.png", "assets/start.png", "content/notes.md", "content/plan.md"]);
    expect(Array.from(now.files.get("assets/shot.png")!)).toEqual(Array.from(myShot));
    expect(Array.from(now.files.get("assets/shot (pc-1).png")!)).toEqual(Array.from(theirShot));
    expect(now.manifest.items.map((i) => i.path).sort()).toEqual(["assets/shot (pc-1).png", "assets/shot.png", "assets/start.png"]);
    await expect.poll(async () => (await listed(page)).sort()).toEqual(["shot (pc-1).png", "shot.png", "start.png"]);
  });

  test("Escape on the window is Cancel: nothing is written", async ({ page }) => {
    const theirs = theirsWith("2026-02-01T00:00:00.000Z");
    const { win, path } = await forceJoltConflict(page, { prefix: "t9b-esc", theirs });
    await page.keyboard.press("Escape");
    await expect(win).toHaveCount(0);
    expect(Array.from(await core.bytes(path))).toEqual(Array.from(theirs));
  });
});

test("the fixtures themselves are valid (guards the tests' own writer)", () => {
  const s = sessionFixture();
  expect(text(unzip(s).get("content/notes.md")!)).toContain("synthetic session notes");
  expect(manifestFrom(s).version).toBe(1);
});
