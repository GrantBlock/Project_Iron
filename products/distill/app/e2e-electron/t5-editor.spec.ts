// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch } from "./launch";
import { ISO, PNG_RED, SEED_BINARY, SEED_CREATED, SEED_TEXT, SEED_UPDATED, TASKS, ULID, bodyOf, frontMatterOf } from "../test/t5-fixtures";

// T5 acceptance (Lydia, before the code): what the editor does to a real Local library on disk, in the real Electron app
// (`xvfb-run -a pnpm e2e:electron`). The browser spec (e2e/t5-editor.spec.ts) covers the editor itself against a fake bridge;
// here the file system is the judge: write times (mtime against the last key), bytes, no temp files, the watcher.
// Contract: test/T5-CONTRACT.md. Library "Plant Notes" is a temp folder seeded with invented notes, registered in
// <userData>/libraries.json as in e2e-electron/t3-store.spec.ts. Ctrl+N makes the note in the library's root (A).

type Hooked = { __distill?: { state?: () => { tabs: { id: string; path: string | null; title: string; dirty: boolean; view: string }[]; activeTab: string | null; lastSavedAt: string | null } } };
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const editor = (page: Page) => page.getByTestId("editor");
const raw = (page: Page) => editor(page).innerText();

interface Session {
  page: Page;
  root: string;
  file: (name: string) => string;
  read: (name: string) => string;
  lastKey: () => Promise<number>;
  errors: string[];
  notes: () => string[];
}

async function withApp(body: (s: Session) => Promise<void>) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t5-e2e-")));
  const root = join(home, "Plant Notes");
  mkdirSync(root, { recursive: true });
  for (const [p, text] of Object.entries(SEED_TEXT)) writeFileSync(join(root, p), text);
  for (const [p, bytes] of Object.entries(SEED_BINARY)) {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), bytes);
  }
  mkdirSync(join(home, "user-data"), { recursive: true });
  writeFileSync(join(home, "user-data", "libraries.json"), JSON.stringify({ version: 1, libraries: [{ id: "lib-local", name: "Plant Notes", root, scope: "local", isObsidianVault: false }] }));
  const { app, close } = await launch({ home });
  const errors: string[] = [];
  try {
    const page = await app.firstWindow();
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(page.getByTestId("note-row").first()).toBeVisible();
    await page.evaluate(() => {
      const w = window as unknown as { __lastKey: number };
      w.__lastKey = 0;
      window.addEventListener("keydown", () => (w.__lastKey = Date.now()), true);
    });
    await body({
      page,
      root,
      file: (n) => join(root, n),
      read: (n) => readFileSync(join(root, n), "utf8"),
      lastKey: () => page.evaluate(() => (window as unknown as { __lastKey: number }).__lastKey),
      errors,
      notes: () => readdirSync(root).filter((n) => /\.md$/i.test(n) && !(n in SEED_TEXT)),
    });
    expect(errors, "console errors").toEqual([]);
  } finally {
    await close();
    rmSync(home, { recursive: true, force: true });
  }
}

async function openNote(page: Page, file: string, title = file) {
  await page.getByTestId("note-row").filter({ hasText: new RegExp(`^${file}$`) }).click();
  await expect(page.getByTestId("tab").filter({ hasText: title }).and(page.locator('[aria-selected="true"]'))).toHaveCount(1);
  await expect(editor(page)).toBeVisible();
}
async function newNote(page: Page) {
  await page.keyboard.press("Control+n");
  await expect(editor(page)).toBeFocused();
}
async function stays(page: Page, check: () => boolean, ms = 1500) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    expect(check()).toBe(true);
    await page.waitForTimeout(100);
  }
}
const snapshot = (s: Session, name: string) => ({ bytes: s.read(name), mtime: statSync(s.file(name)).mtimeMs, ino: statSync(s.file(name)).ino, dir: readdirSync(s.root).sort().join("|") });

test("Ctrl+N and typing: the file is on disk within 1 s of the last key (measured), named after the title, with id, created, updated, and no temp file left", async () => {
  await withApp(async (s) => {
    await newNote(s.page);
    await s.page.keyboard.type("# Pump skid notes\n\nCheck the drive", { delay: 25 });
    await expect.poll(() => (existsSync(s.file("Pump skid notes.md")) ? s.read("Pump skid notes.md") : ""), { timeout: 5000 }).toContain("Check the drive");
    const lastKey = await s.lastKey();
    const written = statSync(s.file("Pump skid notes.md")).mtimeMs;
    expect(written - lastKey, "ms from the last key to the file's mtime").toBeLessThanOrEqual(1000);
    expect(written - lastKey, "the file was written after the last key").toBeGreaterThanOrEqual(-20);
    const text = s.read("Pump skid notes.md");
    const fm = frontMatterOf(text);
    expect(fm.id).toMatch(ULID);
    expect(fm.created).toMatch(ISO);
    expect(fm.updated).toMatch(ISO);
    expect(Math.abs(Date.now() - Date.parse(fm.created))).toBeLessThan(120_000);
    expect(bodyOf(text)).toBe("# Pump skid notes\n\nCheck the drive");
    expect(s.notes()).toEqual(["Pump skid notes.md"]);
    expect(readdirSync(s.root).filter((n) => /tmp|\.tmp|~$/i.test(n))).toEqual([]);
    const st = await state(s.page);
    expect(st.tabs[0]).toMatchObject({ path: "Pump skid notes.md", title: "Pump skid notes", dirty: false });
    expect(Date.parse(st.lastSavedAt!)).toBeGreaterThan(lastKey - 1);
  });
});

test("an existing note: edit, written within 1 s; `updated` changes, id and created stay, the unknown key and its comment stay", async () => {
  await withApp(async (s) => {
    await openNote(s.page, "Tasks");
    await editor(s.page).getByText("third task", { exact: true }).click();
    await s.page.keyboard.press("End");
    await s.page.keyboard.type(" today", { delay: 25 });
    await expect.poll(() => s.read("Tasks.md"), { timeout: 5000 }).toContain("third task today");
    const lastKey = await s.lastKey();
    expect(statSync(s.file("Tasks.md")).mtimeMs - lastKey).toBeLessThanOrEqual(1000);
    const after = s.read("Tasks.md");
    const fm = frontMatterOf(after);
    expect(fm.id).toBe("01JF3Z8K6Q2W9X7V4T0RMB5N1D");
    expect(fm.created).toBe(SEED_CREATED);
    expect(fm.updated).toMatch(ISO);
    expect(fm.updated).not.toBe(SEED_UPDATED);
    expect(Math.abs(Date.now() - Date.parse(fm.updated))).toBeLessThan(120_000);
    expect(after.replace(/^updated: .*$/m, "updated: X")).toBe(TASKS.replace(/^updated: .*$/m, "updated: X").replace("- [ ] third task", "- [ ] third task today"));
    expect(s.notes()).toEqual([]);
  });
});

test("no write when the text is unchanged: open, Source toggle, tab switch, a letter typed and deleted leave the file, its mtime and the folder alone", async () => {
  await withApp(async (s) => {
    const before = snapshot(s, "Tasks.md");
    await openNote(s.page, "Tasks");
    await openNote(s.page, "Marks");
    await openNote(s.page, "Tasks");
    await s.page.keyboard.press("Control+e");
    await s.page.keyboard.press("Control+e");
    await editor(s.page).getByText("third task", { exact: true }).click();
    await s.page.keyboard.type("x");
    await s.page.keyboard.press("Backspace");
    await stays(s.page, () => JSON.stringify(snapshot(s, "Tasks.md")) === JSON.stringify(before));
    expect((await state(s.page)).tabs.every((t) => !t.dirty)).toBe(true);
  });
});

test("Source and live show different text but the file bytes are identical either way", async () => {
  await withApp(async (s) => {
    const before = snapshot(s, "Marks.md");
    await openNote(s.page, "Marks");
    await editor(s.page).getByText("last line", { exact: true }).click();
    expect(await raw(s.page)).not.toContain("**bold**");
    await s.page.keyboard.press("Control+e");
    await expect.poll(async () => (await state(s.page)).tabs[0].view).toBe("source");
    expect(await raw(s.page)).toContain("**bold**");
    await stays(s.page, () => JSON.stringify(snapshot(s, "Marks.md")) === JSON.stringify(before), 1300);
    await s.page.keyboard.press("Control+e");
    await expect.poll(async () => (await state(s.page)).tabs[0].view).toBe("live");
    expect(await raw(s.page)).not.toContain("**bold**");
    await stays(s.page, () => JSON.stringify(snapshot(s, "Marks.md")) === JSON.stringify(before), 1300);
  });
});

test("clicking a task checkbox writes `- [x]` and nothing else in the file changes but `updated`", async () => {
  await withApp(async (s) => {
    await openNote(s.page, "Tasks");
    await editor(s.page).getByRole("checkbox").first().click();
    await expect.poll(() => s.read("Tasks.md"), { timeout: 5000 }).toContain("- [x] first task");
    const norm = (t: string) => t.replace(/^updated: .*$/m, "updated: X");
    expect(norm(s.read("Tasks.md"))).toBe(norm(TASKS).replace("- [ ] first task", "- [x] first task"));
    expect(frontMatterOf(s.read("Tasks.md")).updated).not.toBe(SEED_UPDATED);
  });
});

test("paste an image: a real file in <note>.assets/ with the pasted bytes, the link at the cursor in the file, the image renders", async () => {
  await withApp(async (s) => {
    await newNote(s.page);
    await s.page.keyboard.type("# Valve list\n\nbefore after");
    for (let i = 0; i < 5; i++) await s.page.keyboard.press("ArrowLeft");
    await editor(s.page).evaluate((el, b64) => {
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "image.png", { type: "image/png" }));
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, PNG_RED.toString("base64"));
    await expect.poll(() => (existsSync(s.file("Valve list.assets")) ? readdirSync(s.file("Valve list.assets")) : []), { timeout: 5000 }).toHaveLength(1);
    const [name] = readdirSync(s.file("Valve list.assets"));
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
    expect(name).toMatch(/^paste-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.png$/);
    // Today, within a minute of the test (the minute may have turned over while the app worked).
    const yesterdayMinute = new Date(d.getTime() - 120_000);
    expect(name.slice(6, 16) === stamp.slice(0, 10) || name.slice(6, 16) === `${yesterdayMinute.getFullYear()}-${p(yesterdayMinute.getMonth() + 1)}-${p(yesterdayMinute.getDate())}`).toBe(true);
    expect(readFileSync(join(s.file("Valve list.assets"), name)).equals(PNG_RED)).toBe(true);
    await expect.poll(() => (existsSync(s.file("Valve list.md")) ? s.read("Valve list.md") : ""), { timeout: 5000 }).toContain(`before ![[Valve list.assets/${name}]]after`);
    await s.page.keyboard.press("Control+Home");
    const img = editor(s.page).locator("img");
    await expect(img).toHaveCount(1);
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  });
});

test("an image already in <note>.assets/ renders from the real file", async () => {
  await withApp(async (s) => {
    await openNote(s.page, "Gallery");
    await editor(s.page).getByText("last line", { exact: true }).click();
    const img = editor(s.page).locator("img");
    await expect(img).toHaveCount(1);
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  });
});

test("renaming the title asks; Rename file moves the note and its .assets on disk", async () => {
  await withApp(async (s) => {
    await newNote(s.page);
    await s.page.keyboard.type("# Pump skid notes\n\nbody");
    await expect.poll(() => existsSync(s.file("Pump skid notes.md")), { timeout: 5000 }).toBe(true);
    await editor(s.page).evaluate((el, b64) => {
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "image.png", { type: "image/png" }));
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, PNG_RED.toString("base64"));
    await expect.poll(() => (existsSync(s.file("Pump skid notes.assets")) ? readdirSync(s.file("Pump skid notes.assets")).length : 0), { timeout: 5000 }).toBe(1);
    await expect.poll(async () => (await state(s.page)).tabs[0].dirty, { timeout: 5000 }).toBe(false);
    await s.page.keyboard.press("Control+Home");
    await s.page.keyboard.press("End");
    for (let i = 0; i < 6; i++) await s.page.keyboard.press("Backspace");
    const dialog = s.page.getByRole("dialog", { name: /rename/i });
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await dialog.getByRole("button", { name: "Rename file" }).click();
    await expect.poll(() => existsSync(s.file("Pump skid.md")), { timeout: 5000 }).toBe(true);
    expect(existsSync(s.file("Pump skid notes.md"))).toBe(false);
    expect(readdirSync(s.file("Pump skid.assets"))).toHaveLength(1);
    expect(existsSync(s.file("Pump skid notes.assets"))).toBe(false);
    expect(s.read("Pump skid.md")).toContain("# Pump skid\n");
    expect((await state(s.page)).tabs[0]).toMatchObject({ path: "Pump skid.md", title: "Pump skid" });
  });
});

test("an external edit (the real watcher) reloads a clean tab", async () => {
  await withApp(async (s) => {
    await openNote(s.page, "Tasks");
    const before = snapshot(s, "Tasks.md");
    writeFileSync(s.file("Tasks.md"), TASKS.replace("- [ ] first task", "- [ ] first task from outside"));
    await expect.poll(() => raw(s.page), { timeout: 5000 }).toContain("first task from outside");
    await expect(s.page.getByTestId("changed-on-disk")).toHaveCount(0);
    expect((await state(s.page)).tabs[0].dirty).toBe(false);
    expect(s.read("Tasks.md")).toContain("from outside");
    expect(before.bytes).not.toContain("from outside");
    // The app did not write it back: it is still exactly what the other program wrote.
    await stays(s.page, () => s.read("Tasks.md") === TASKS.replace("- [ ] first task", "- [ ] first task from outside"), 1300);
  });
});

test("an external edit under a tab with unsaved text is not overwritten: Changed on disk, Keep mine writes mine, Load theirs takes theirs", async () => {
  await withApp(async (s) => {
    const THEIRS = TASKS.replace("- [ ] first task", "- [ ] first task from outside");
    await openNote(s.page, "Tasks");
    await editor(s.page).getByText("third task", { exact: true }).click();
    await s.page.keyboard.press("End");
    await s.page.keyboard.type(" mine");
    writeFileSync(s.file("Tasks.md"), THEIRS);
    const banner = s.page.getByTestId("changed-on-disk");
    await expect(banner).toBeVisible({ timeout: 5000 });
    await expect(banner).toContainText("Changed on disk");
    await stays(s.page, () => s.read("Tasks.md") === THEIRS, 1500);
    expect(await raw(s.page)).toContain("third task mine");
    await banner.getByRole("button", { name: "Keep mine" }).click();
    await expect(banner).toBeHidden();
    await expect.poll(() => s.read("Tasks.md"), { timeout: 5000 }).toContain("third task mine");
    expect(s.read("Tasks.md")).not.toContain("from outside");

    // And again, the other way: Load theirs.
    const THEIRS2 = s.read("Tasks.md").replace("third task mine", "third task theirs");
    await s.page.keyboard.type("!");
    writeFileSync(s.file("Tasks.md"), THEIRS2);
    await expect(banner).toBeVisible({ timeout: 5000 });
    await banner.getByRole("button", { name: "Load theirs" }).click();
    await expect(banner).toBeHidden();
    await expect.poll(() => raw(s.page)).toContain("third task theirs");
    expect(await raw(s.page)).not.toContain("mine!");
    await stays(s.page, () => s.read("Tasks.md") === THEIRS2, 1200);
    expect((await state(s.page)).tabs[0].dirty).toBe(false);
  });
});
