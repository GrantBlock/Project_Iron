// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { defaultSeed, fake, installFakeBridge } from "../test/t5-fake-bridge";
import { PNG_BLUE, PNG_RED, TASKS } from "../test/t5-fixtures";

// T5 round 2 (Lydia): tests for Farengar's review r1 (reviews/T5-review-r1.md), written before the fixes. Browser build on
// the fake bridge, as e2e/t5-editor.spec.ts. Contract: test/T5-CONTRACT.md, section "Round 2". The quit/close flush is
// in e2e-electron/t5-round2.spec.ts, the IPC rename rule in test/t5-ipc-rename.test.ts.

test.use({ timezoneId: "UTC", viewport: { width: 1440, height: 900 } });

type Tab = { id: string; path: string | null; title: string; dirty: boolean; view: "live" | "source" };
type Hooked = { __distill?: { state?: () => { tabs: Tab[]; activeTab: string | null } } };
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const editor = (page: Page) => page.getByTestId("editor");
const tabs = (page: Page) => page.getByTestId("tab");
const tabOf = (page: Page, title: string) => tabs(page).filter({ hasText: title });
const raw = (page: Page) => editor(page).innerText();

async function boot(page: Page, extra: Record<string, string | { base64: string }> = {}) {
  await page.addInitScript(installFakeBridge, defaultSeed(extra));
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
  await expect(page.getByTestId("note-row").first()).toBeVisible();
  return fake(page);
}
async function openNote(page: Page, file: string, title = file) {
  await page.getByTestId("note-row").filter({ hasText: new RegExp(`^${file}$`) }).click();
  await expect(tabs(page).filter({ hasText: title }).and(page.locator('[aria-selected="true"]'))).toHaveCount(1);
  await expect(editor(page)).toBeVisible();
}
async function newNote(page: Page) {
  await page.keyboard.press("Control+n");
  await expect(editor(page)).toBeFocused();
}
async function stays(page: Page, check: () => Promise<boolean>, ms = 1200) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    expect(await check()).toBe(true);
    await page.waitForTimeout(100);
  }
}
type Pic = { name: string; type: string; bytes: Buffer };
const enc = (list: Pic[]) => list.map((f) => ({ name: f.name, type: f.type, b64: f.bytes.toString("base64") }));
/** One paste event per picture, all dispatched in the same task: no await between them (two quick pastes). */
async function pasteTogether(page: Page, list: Pic[]) {
  await editor(page).evaluate((el, pics) => {
    for (const f of pics) {
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }
  }, enc(list));
}
async function drop(page: Page, list: Pic[]) {
  await editor(page).evaluate((el, pics) => {
    const dt = new DataTransfer();
    for (const f of pics) dt.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + 10 }));
  }, enc(list));
}

// ---------------------------------------------------------------------------------------------------------------------
test.describe("closing a tab never throws unsaved text away (review r1, must-fix 2)", () => {
  const THEIRS = TASKS.replace("- [ ] first task", "- [ ] first task from outside");

  test("a failed save: closing the tab keeps it open and dirty with a notice; the text is still in the editor; once the disk works, closing saves and closes", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Tasks");
    await editor(page).getByText("third task", { exact: true }).click();
    await page.keyboard.press("End");
    await f.failWrites(true);
    await page.keyboard.type(" precious");
    await tabOf(page, "Tasks").getByTestId("tab-close").click();
    const notice = page.getByTestId("editor-notice");
    await expect(notice).toBeVisible({ timeout: 5000 });
    await expect(notice).toContainText(/not saved|could not save|couldn't save/i);
    await expect(tabs(page)).toHaveCount(1);
    const s = await state(page);
    expect(s.tabs).toHaveLength(1);
    expect(s.tabs[0]).toMatchObject({ path: "Tasks.md", dirty: true });
    expect(await raw(page)).toContain("third task precious");
    expect(await f.text("Tasks.md")).toBe(TASKS);
    // The disk comes back: closing again saves, then closes.
    await f.failWrites(false);
    await tabOf(page, "Tasks").getByTestId("tab-close").click();
    await expect(tabs(page)).toHaveCount(0, { timeout: 5000 });
    expect(await f.text("Tasks.md")).toContain("third task precious");
  });

  test("a failed save of a note never saved: closing keeps the tab and its text (no create happened)", async ({ page }) => {
    const f = await boot(page);
    await newNote(page);
    await f.failWrites(true);
    await page.keyboard.type("# Pump skid notes\n\nvery precious");
    await tabs(page).first().getByTestId("tab-close").click();
    await expect(page.getByTestId("editor-notice")).toBeVisible({ timeout: 5000 });
    await expect(tabs(page)).toHaveCount(1);
    expect(await raw(page)).toContain("very precious");
    expect((await state(page)).tabs[0]).toMatchObject({ path: null, dirty: true });
    await f.failWrites(false);
    await tabs(page).first().getByTestId("tab-close").click();
    await expect(tabs(page)).toHaveCount(0, { timeout: 5000 });
    expect(await f.text("Pump skid notes.md")).toContain("very precious");
  });

  test("a tab in conflict (Changed on disk): closing keeps it open, the banner stays, the file keeps their text, my text is still in the editor", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Tasks");
    await editor(page).getByText("third task", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" mine");
    await f.external("Tasks.md", THEIRS);
    const banner = page.getByTestId("changed-on-disk");
    await expect(banner).toBeVisible({ timeout: 5000 });
    await tabOf(page, "Tasks").getByTestId("tab-close").click();
    await expect(tabs(page)).toHaveCount(1);
    await expect(banner).toBeVisible();
    expect((await state(page)).tabs[0].dirty).toBe(true);
    expect(await raw(page)).toContain("third task mine");
    await stays(page, async () => (await f.text("Tasks.md")) === THEIRS);
    // Resolving it (Keep mine) lets the tab close, with my text on disk.
    await banner.getByRole("button", { name: "Keep mine" }).click();
    await expect.poll(() => f.text("Tasks.md"), { timeout: 5000 }).toContain("third task mine");
    await tabOf(page, "Tasks").getByTestId("tab-close").click();
    await expect(tabs(page)).toHaveCount(0, { timeout: 5000 });
  });

  test("a clean tab and a tab whose save works still close at once (no notice)", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, "Tasks");
    await editor(page).getByText("third task", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" fine");
    await tabOf(page, "Tasks").getByTestId("tab-close").click();
    await expect(tabs(page)).toHaveCount(0, { timeout: 5000 });
    await expect(page.getByTestId("editor-notice")).toHaveCount(0);
    expect(await f.text("Tasks.md")).toContain("third task fine");
    await openNote(page, "Marks");
    await tabOf(page, "Marks").getByTestId("tab-close").click();
    await expect(tabs(page)).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("CRLF notes keep CRLF (review r1, must-fix 3)", () => {
  const CRLF_NOTE =
    "---\r\nid: 01JF3Z8K6Q2W9X7V4T0RMB5N1E\r\ncreated: 2026-12-12T15:04:00Z\r\nupdated: 2026-12-12T15:20:11Z\r\ntags: [win, vault]\r\n---\r\n# Crlf note\r\n\r\nline one\r\nline two\r\n\r\nlast line\r\n";

  test("one character typed in a CRLF note: every untouched line, body and front matter, keeps CRLF byte for byte", async ({ page }) => {
    const f = await boot(page, { "Crlf note.md": CRLF_NOTE });
    await openNote(page, "Crlf note");
    await editor(page).getByText("line two", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type("x");
    await expect.poll(() => f.text("Crlf note.md"), { timeout: 5000 }).toContain("line twox");
    const after = (await f.text("Crlf note.md"))!;
    expect(after.match(/(?<!\r)\n/g), "a bare LF in the file").toBeNull();
    const norm = (t: string) => t.replace(/^updated: .*$/m, "updated: X");
    expect(norm(after)).toBe(norm(CRLF_NOTE).replace("line two", "line twox"));
  });

  test("a CRLF note is not rewritten when only opened, viewed in Source, or typed and deleted", async ({ page }) => {
    const f = await boot(page, { "Crlf note.md": CRLF_NOTE });
    await openNote(page, "Crlf note");
    await page.keyboard.press("Control+e");
    await page.keyboard.press("Control+e");
    await editor(page).getByText("line two", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type("x");
    await page.keyboard.press("Backspace");
    await stays(page, async () => (await f.text("Crlf note.md")) === CRLF_NOTE && (await f.log()).length === 0);
  });

  test("a new line typed in a CRLF note is a CRLF too", async ({ page }) => {
    const f = await boot(page, { "Crlf note.md": CRLF_NOTE });
    await openNote(page, "Crlf note");
    await editor(page).getByText("line two", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("line three");
    await expect.poll(() => f.text("Crlf note.md"), { timeout: 5000 }).toContain("line three");
    const after = (await f.text("Crlf note.md"))!;
    expect(after).toContain("line two\r\nline three\r\n\r\nlast line\r\n");
    expect(after.match(/(?<!\r)\n/g)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("attachments (review r1, should-fix 4 and 5)", () => {
  test("two pastes in the same minute, dispatched together: distinct names (the second -2), both files, both embeds in the note", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-13T09:12:30Z"));
    const f = await boot(page);
    await newNote(page);
    await page.keyboard.type("# Valve list\n\nend");
    await pasteTogether(page, [
      { name: "image.png", type: "image/png", bytes: PNG_RED },
      { name: "image.png", type: "image/png", bytes: PNG_BLUE },
    ]);
    const A = "Valve list.assets/paste-2026-12-13-0912.png";
    const B = "Valve list.assets/paste-2026-12-13-0912-2.png";
    await expect.poll(async () => (await f.has(A)) && (await f.has(B)), { timeout: 5000 }).toBe(true);
    expect([await f.base64(A), await f.base64(B)].sort()).toEqual([PNG_RED.toString("base64"), PNG_BLUE.toString("base64")].sort());
    await expect.poll(async () => ((await f.text("Valve list.md")) ?? "").includes(`![[${B}]]`) && ((await f.text("Valve list.md")) ?? "").includes(`![[${A}]]`), { timeout: 5000 }).toBe(true);
    const text = (await f.text("Valve list.md"))!;
    expect(text.split(`![[${A}]]`)).toHaveLength(2);
    expect(text.split(`![[${B}]]`)).toHaveLength(2);
    await expect(page.getByTestId("editor-notice")).toHaveCount(0);
    await page.keyboard.press("Control+Home");
    await expect(editor(page).locator("img")).toHaveCount(2);
  });

  test("a pasted JPEG is saved as .jpg and a pasted WebP as .webp (their own bytes), and the embeds point at them", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-13T09:12:30Z"));
    const f = await boot(page);
    await newNote(page);
    await page.keyboard.type("# Valve list\n\nend");
    // The bytes are a valid PNG under a JPEG/WebP label: the browser sniffs the image; the app must not re-encode or rename by content.
    await pasteTogether(page, [{ name: "shot.jpg", type: "image/jpeg", bytes: PNG_RED }]);
    await expect.poll(() => f.has("Valve list.assets/paste-2026-12-13-0912.jpg"), { timeout: 5000 }).toBe(true);
    expect(await f.base64("Valve list.assets/paste-2026-12-13-0912.jpg")).toBe(PNG_RED.toString("base64"));
    await pasteTogether(page, [{ name: "shot.webp", type: "image/webp", bytes: PNG_BLUE }]);
    await expect.poll(async () => (await f.paths()).filter((p) => p.endsWith(".webp")), { timeout: 5000 }).toHaveLength(1);
    const webp = (await f.paths()).find((p) => p.endsWith(".webp"))!;
    expect(webp).toMatch(/^Valve list\.assets\/paste-2026-12-13-0912(-\d+)?\.webp$/);
    expect(await f.base64(webp)).toBe(PNG_BLUE.toString("base64"));
    expect((await f.paths()).filter((p) => p.endsWith(".png") && p.startsWith("Valve list.assets/"))).toEqual([]);
    await expect.poll(() => f.text("Valve list.md"), { timeout: 5000 }).toContain(`![[${webp}]]`);
    expect(await f.text("Valve list.md")).toContain("![[Valve list.assets/paste-2026-12-13-0912.jpg]]");
    await page.keyboard.press("Control+Home");
    const imgs = editor(page).locator("img");
    await expect(imgs).toHaveCount(2);
    await expect.poll(() => imgs.evaluateAll((l) => l.every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
  });

  test("a multi-file drop that fails on the third file leaves no orphan: every file that landed in .assets/ has its embed in the note", async ({ page }) => {
    const f = await boot(page);
    await newNote(page);
    await page.keyboard.type("# Valve list\n\nbody");
    await expect.poll(() => f.has("Valve list.md"), { timeout: 5000 }).toBe(true);
    await f.failCreate("photo3");
    await drop(page, [
      { name: "photo1.png", type: "image/png", bytes: PNG_RED },
      { name: "photo2.png", type: "image/png", bytes: PNG_BLUE },
      { name: "photo3.png", type: "image/png", bytes: PNG_RED },
    ]);
    await expect(page.getByTestId("editor-notice")).toBeVisible({ timeout: 5000 });
    await expect.poll(async () => (await f.paths()).filter((p) => p.startsWith("Valve list.assets/")).length, { timeout: 5000 }).toBeGreaterThanOrEqual(0);
    await expect.poll(async () => await f.text("Valve list.md"), { timeout: 5000 }).toContain("body");
    // Settle: the autosave of the embeds that were inserted.
    await expect.poll(async () => (await state(page)).tabs[0].dirty, { timeout: 5000 }).toBe(false);
    const landed = (await f.paths()).filter((p) => p.startsWith("Valve list.assets/"));
    const text = (await f.text("Valve list.md"))!;
    expect(landed, "photo3 must not exist").not.toContain("Valve list.assets/photo3.png");
    for (const p of landed) expect(text, `embed for ${p}`).toContain(`![[${p}]]`);
    expect(text).not.toContain("photo3");
    expect(landed.sort()).toEqual(["Valve list.assets/photo1.png", "Valve list.assets/photo2.png"]);
  });
});
