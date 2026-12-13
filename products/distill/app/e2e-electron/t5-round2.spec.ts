// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch } from "./launch";
import { SEED_BINARY, SEED_TEXT } from "../test/t5-fixtures";

// T5 round 2 (Lydia), review r1 must-fix 1 and 3 on a real disk: text typed in the last 400 ms before the window closes or
// the app quits is on disk afterwards; a CRLF note keeps CRLF byte for byte. Contract: test/T5-CONTRACT.md, "Round 2".
// Run: `xvfb-run -a pnpm e2e:electron`. Same library setup as e2e-electron/t5-editor.spec.ts.

type Hooked = { __distill?: { state?: () => unknown } };
const editor = (page: Page) => page.getByTestId("editor");

async function withApp(extra: Record<string, string>, body: (s: { app: ElectronApplication; page: Page; root: string; read: (n: string) => string }) => Promise<void>) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t5r2-e2e-")));
  const root = join(home, "Plant Notes");
  mkdirSync(root, { recursive: true });
  for (const [p, text] of Object.entries({ ...SEED_TEXT, ...extra })) writeFileSync(join(root, p), text);
  for (const [p, bytes] of Object.entries(SEED_BINARY)) {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), bytes);
  }
  mkdirSync(join(home, "user-data"), { recursive: true });
  writeFileSync(join(home, "user-data", "libraries.json"), JSON.stringify({ version: 1, libraries: [{ id: "lib-local", name: "Plant Notes", root, scope: "local", isObsidianVault: false }] }));
  const { app, close } = await launch({ home });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(page.getByTestId("note-row").first()).toBeVisible();
    await body({ app, page, root, read: (n) => readFileSync(join(root, n), "utf8") });
  } finally {
    await close();
    rmSync(home, { recursive: true, force: true });
  }
}

const FIRST = "# Quit flush test\n\nfirst sentence";
const LATE = " SECOND-SENTENCE-TYPED-JUST-BEFORE-CLOSE";

async function typeThenLeave(leave: (app: ElectronApplication) => Promise<unknown>) {
  await withApp({}, async ({ app, page, root, read }) => {
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type(FIRST);
    await expect.poll(() => { try { return read("Quit flush test.md"); } catch { return ""; } }, { timeout: 5000 }).toContain("first sentence");
    await page.waitForTimeout(300);
    await page.keyboard.type(LATE, { delay: 0 });
    const closed = app.waitForEvent("close", { timeout: 15_000 });
    await leave(app); // within a few ms of the last key, far inside the 400 ms debounce
    await closed;
    const text = readFileSync(join(root, "Quit flush test.md"), "utf8");
    expect(text).toContain(FIRST.split("\n\n")[1] + LATE);
    expect(text).toMatch(/^---\r?\nid: /);
  });
}

test("closing the window right after the last key: the text typed in the last 400 ms is on disk", async () => {
  await typeThenLeave((app) => app.evaluate(({ BrowserWindow }) => void BrowserWindow.getAllWindows()[0].close()));
});

test("quitting the app right after the last key: the text typed in the last 400 ms is on disk", async () => {
  await typeThenLeave((app) => app.evaluate(({ app: a }) => void a.quit()));
});

test("closing right after an edit to an existing note keeps the edit (and the file stays valid)", async () => {
  await withApp({}, async ({ app, page, root, read }) => {
    await page.getByTestId("note-row").filter({ hasText: /^Tasks$/ }).click();
    await editor(page).getByText("third task", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" last-second");
    const closed = app.waitForEvent("close", { timeout: 15_000 });
    await app.evaluate(({ BrowserWindow }) => void BrowserWindow.getAllWindows()[0].close());
    await closed;
    expect(readFileSync(join(root, "Tasks.md"), "utf8")).toContain("- [ ] third task last-second\n");
    void read;
  });
});

test("a CRLF note on disk: one character typed leaves every other line CRLF, front matter included (bytes)", async () => {
  const CRLF = "---\r\nid: 01JF3Z8K6Q2W9X7V4T0RMB5N1E\r\ncreated: 2026-12-12T15:04:00Z\r\nupdated: 2026-12-12T15:20:11Z\r\ntags: [win, vault]\r\n---\r\n# Crlf note\r\n\r\nline one\r\nline two\r\n\r\nlast line\r\n";
  await withApp({ "Crlf note.md": CRLF }, async ({ page, read }) => {
    await page.getByTestId("note-row").filter({ hasText: /^Crlf note$/ }).click();
    await editor(page).getByText("line two", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type("x");
    await expect.poll(() => read("Crlf note.md"), { timeout: 5000 }).toContain("line twox");
    const after = read("Crlf note.md");
    expect(after.match(/(?<!\r)\n/g), "a bare LF in the file").toBeNull();
    const norm = (t: string) => t.replace(/^updated: .*$/m, "updated: X");
    expect(norm(after)).toBe(norm(CRLF).replace("line two", "line twox"));
  });
});
