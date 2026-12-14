// SPDX-License-Identifier: AGPL-3.0-only
// Helpers shared by the T6 browser specs (Lydia): boot the three-library fake bridge, find things by the ids of
// test/T6-CONTRACT.md, read the editor's caret and viewport. Not a test file.
import { expect, type Locator, type Page } from "@playwright/test";
import { fake4, installFakeBridge4, type T4Seed } from "./t4-fake-bridge";
import { t6Seed } from "./t6-fixtures";

export interface IndexState { notes: number; links: number; unresolved: number; tags: Record<string, number> }
export interface Tab { id: string; path: string | null; title: string; dirty: boolean; view: string }
export interface State { tabs: Tab[]; activeTab: string | null; sidebar: { selected: string | null; expanded: string[]; recent: string[]; pinned: string[] }; index: IndexState }
type Hooked = { __distill?: { state?: () => State } };

export const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
export const indexOf = async (page: Page) => (await state(page)).index;
export const activeTab = async (page: Page) => {
  const s = await state(page);
  return s.tabs.find((t) => t.id === s.activeTab) ?? null;
};
export const editor = (page: Page) => page.getByTestId("editor");
export const item = (page: Page, lib: string, path: string): Locator => page.locator(`[data-testid="tree-item"][data-library="${lib}"][data-path="${path}"]`);
export const noteRow = (page: Page, lib: string, path: string) => item(page, lib, path).getByTestId("note-row");
export const folderRow = (page: Page, lib: string, path: string) => item(page, lib, path).getByTestId("folder-row");
export const libHeader = (page: Page, lib: string) => page.getByTestId(`library-${lib}`).getByTestId("library-header");
export const notice = (page: Page) => page.getByTestId("sidebar-notice");
export const right = (page: Page) => page.getByTestId("col-right");
export const header = (page: Page, section: string) => right(page).locator(`[data-testid="section-header"][data-section="${section}"]`);
export const body = (page: Page, section: string) => right(page).locator(`[data-testid="section-body"][data-section="${section}"]`);
/** A rendered link of the open note by its visible text (a label, or the name when there is none). */
export const link = (page: Page, text: string | RegExp) => editor(page).locator("[data-wikilink]").filter({ hasText: typeof text === "string" ? new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) : text });
export const unresolved = (page: Page) => editor(page).locator('[data-wikilink][data-unresolved="true"]');

export const LOCAL = "lib-local";
export const SHOP = "lib-shop";
export const SHARED = "lib-shared";
export const PUMP = "Projects/Pump skid notes.md";

export async function boot(page: Page, seed: T4Seed = t6Seed(), waitForIndexNote = true) {
  await page.addInitScript(installFakeBridge4, seed);
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
  if (waitForIndexNote) await expect(noteRow(page, LOCAL, "Index.md")).toBeVisible();
  return fake4(page);
}
export async function openNote(page: Page, lib: string, path: string) {
  if (path.includes("/")) {
    // The sidebar lists lazily: open the folders on the way.
    const parts = path.split("/").slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const f = parts.slice(0, i).join("/");
      if ((await item(page, lib, f).getAttribute("aria-expanded")) === "false") await folderRow(page, lib, f).click();
    }
  }
  await noteRow(page, lib, path).click();
  await expect.poll(async () => (await activeTab(page))?.path).toBe(path);
  await expect(editor(page)).toBeVisible();
}
export async function typeAtEnd(page: Page, text: string) {
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText(text);
}
export async function renameInSidebar(page: Page, lib: string, path: string, newName: string) {
  await item(page, lib, path).focus();
  await page.keyboard.press("F2");
  await expect(page.getByTestId("inline-input")).toBeFocused();
  await page.keyboard.press("Control+a");
  await page.keyboard.type(newName);
  await page.keyboard.press("Enter");
}
/** The text of the editor line the caret is on (DOM selection), or null. */
export const caretLine = (page: Page) =>
  page.evaluate(() => {
    const n = getSelection()?.anchorNode;
    const el = n instanceof Element ? n : n?.parentElement;
    return el?.closest(".cm-line")?.textContent ?? null;
  });
/** Is the element fully inside the editor's visible area (below the toolbar, above the status bar, inside the viewing column)? */
export async function inView(page: Page, loc: Locator): Promise<boolean> {
  if ((await loc.count()) === 0) return false;
  const b = await loc.first().boundingBox();
  const col = await page.getByTestId("col-view").boundingBox();
  const tool = await page.getByTestId("editor-toolbar").boundingBox();
  const status = await page.getByTestId("status-bar").boundingBox();
  if (!b || !col || !tool || !status) return false;
  return b.y >= tool.y + tool.height - 1 && b.y + b.height <= Math.min(col.y + col.height, status.y) + 1 && b.x >= col.x - 1 && b.x + b.width <= col.x + col.width + 1;
}
/** A style signature: what makes an unresolved link look different from a resolved one. */
export const look = (loc: Locator) =>
  loc.first().evaluate((el) => {
    const c = getComputedStyle(el);
    return [c.color, c.textDecorationLine, c.textDecorationStyle, c.textDecorationColor, c.fontStyle, c.opacity, c.backgroundColor, c.borderBottomStyle].join("|");
  });
/** Every note text of one library of the fake, by path. */
export async function textsOf(f: ReturnType<typeof fake4>, lib: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const p of await f.notes(lib)) out[p] = (await f.text(lib, p))!;
  return out;
}
