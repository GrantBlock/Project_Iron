// SPDX-License-Identifier: AGPL-3.0-only
// Helpers shared by the T7 browser and Electron specs (Lydia): open Quick open and the Search panel, read what they show by the ids of
// test/T7-CONTRACT.md, set filters through the UI, measure a keystroke-to-results time in the page. Not a test file.
import { expect, type Locator, type Page } from "@playwright/test";
import { fake4, installFakeBridge4, type T4Seed } from "./t4-fake-bridge";
import { t7Seed } from "./t7-fixtures";

export { LOCAL, SHARED, SHOP, noteRow, folderRow, item, libHeader, activeTab, state as stateOf, editor, notice, caretLine, inView, openNote, typeAtEnd, renameInSidebar, body } from "./t6-ui";

export interface SearchFiltersState { scope: "all" | "local" | "shared"; library: string | null; folder: string | null; tag: string | null; updatedFrom: string | null; updatedTo: string | null }
export interface SearchState { query: string; filters: SearchFiltersState; results: number; indexedNotes: number; lastBuildMs: number | null; source: "cache" | "files" | null }
type Hooked = { __distill?: { state?: () => { search: SearchState; tabs: { id: string; path: string | null; title: string; dirty: boolean }[]; activeTab: string | null; sidebar: { selected: string | null }; columns: { left: string }; syncState: string } } };
export const searchState = (page: Page): Promise<SearchState> => page.evaluate(() => (window as unknown as Hooked).__distill!.state!().search);
export const fullState = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
export const DEFAULT_FILTERS: SearchFiltersState = { scope: "all", library: null, folder: null, tag: null, updatedFrom: null, updatedTo: null };
/** The panel renders at most this many notes (A); the count above it still says how many matched. */
export const RENDER_LIMIT = 100;

// ---- Quick open ------------------------------------------------------------------------------------------------------------------
export const palette = (p: Page) => p.getByTestId("quick-palette");
export const quickInput = (p: Page) => p.getByTestId("quick-input");
export const quickRows = (p: Page) => p.getByTestId("quick-row");
export const quickCreate = (p: Page) => p.getByTestId("quick-create");
export async function openPalette(page: Page, how: "key" | "button" = "key") {
  if (how === "key") await page.keyboard.press("Control+k");
  else await page.getByTestId("quick-open").click();
  await expect(palette(page)).toBeVisible();
  await expect(quickInput(page)).toBeFocused();
}
export const quickKeys = (p: Page) => quickRows(p).evaluateAll((els) => els.map((e) => `${e.getAttribute("data-library")}:${e.getAttribute("data-path")}`));

// ---- Search panel ----------------------------------------------------------------------------------------------------------------
export const panel = (p: Page) => p.getByTestId("search-panel");
export const searchInput = (p: Page) => p.getByTestId("search-input");
export const groupsLoc = (p: Page) => panel(p).getByTestId("result-group");
export async function openSearch(page: Page, how: "key" | "button" = "key") {
  if (how === "key") await page.keyboard.press("Control+Shift+F");
  else await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(panel(page)).toBeVisible();
  await expect(searchInput(page)).toBeFocused();
}
export async function search(page: Page, query: string) {
  await searchInput(page).fill(query);
}
export interface Group { key: string; title: string; badge: string; path: string; offline: boolean; active: boolean; lines: { line: number; text: string; marks: string[] }[]; more: string | null }
export const readGroups = (page: Page): Promise<Group[]> =>
  groupsLoc(page).evaluateAll((els) =>
    els.map((g) => ({
      key: `${g.getAttribute("data-library")}:${g.getAttribute("data-path")}`,
      title: (g.querySelector('[data-testid="result-title"]') as HTMLElement | null)?.innerText.trim() ?? "",
      badge: (g.querySelector('[data-testid="result-badge"]') as HTMLElement | null)?.innerText.trim() ?? "",
      path: (g.querySelector('[data-testid="result-path"]') as HTMLElement | null)?.innerText.trim() ?? "",
      offline: !!g.querySelector('[data-testid="offline-flag"]'),
      active: g.getAttribute("data-active") === "true",
      lines: Array.from(g.querySelectorAll('[data-testid="result-line"]')).map((l) => ({
        line: Number(l.getAttribute("data-line")),
        text: (l.textContent ?? "").replace(/\s+/g, " ").trim(),
        marks: Array.from(l.querySelectorAll('[data-testid="result-mark"]')).map((m) => m.textContent ?? ""),
      })),
      more: (g.querySelector('[data-testid="result-more"]') as HTMLElement | null)?.innerText.trim() ?? null,
    })),
  );
export const groupKeys = async (page: Page) => (await readGroups(page)).map((g) => g.key);
export const group = (page: Page, key: string): Locator => {
  const i = key.indexOf(":");
  return panel(page).locator(`[data-testid="result-group"][data-library="${key.slice(0, i)}"][data-path="${key.slice(i + 1)}"]`);
};

/** Set the filters through the UI (ids of the contract). Missing keys are left as they are; use `resetFilters` first. */
export async function setFilters(page: Page, f: { scope?: "local" | "shared"; library?: string; folder?: string; tag?: string; updatedFrom?: string; updatedTo?: string }) {
  if (f.scope) await panel(page).locator(`[data-testid="scope-chip"][data-scope="${f.scope}"]`).click();
  if (f.library) await panel(page).getByTestId("filter-library").selectOption(f.library);
  if (f.folder) await panel(page).getByTestId("filter-folder").fill(f.folder);
  if (f.tag) await panel(page).getByTestId("filter-tag").fill(f.tag);
  if (f.updatedFrom) await panel(page).getByTestId("filter-updated-from").fill(f.updatedFrom);
  if (f.updatedTo) await panel(page).getByTestId("filter-updated-to").fill(f.updatedTo);
}
export const resetFilters = (page: Page) => panel(page).getByTestId("filters-reset").click();

/**
 * Keystroke to results shown, measured in the page: from the `input` event of the box to the moment the count reads `expected` results and the
 * panel (or palette) has rendered `groups` rows. The text goes in with one `insertText` (what a paste or a fast typist does), the box empty before.
 */
export async function timeQuery(page: Page, o: { box: "search" | "quick"; query: string; expectedText: RegExp; rows: number }): Promise<number> {
  const ids = o.box === "search" ? { input: "search-input", count: "search-count", row: "result-group" } : { input: "quick-input", count: "quick-count", row: "quick-row" };
  const handle = await page.evaluateHandle((a) => {
    const input = document.querySelector(`[data-testid="${a.ids.input}"]`) as HTMLInputElement;
    const out = { t0: 0, t1: 0 };
    let armed = false;
    input.addEventListener("input", () => { if (!armed) { armed = true; out.t0 = performance.now(); } }, { capture: true, once: true });
    const re = new RegExp(a.re, a.flags);
    const check = () => {
      const c = document.querySelector(`[data-testid="${a.ids.count}"]`);
      const n = document.querySelectorAll(`[data-testid="${a.ids.row}"]`).length;
      if (armed && out.t1 === 0 && c && re.test((c.textContent ?? "").trim()) && n === a.rows) out.t1 = performance.now();
    };
    new MutationObserver(check).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    (window as unknown as { __t7: typeof out }).__t7 = out;
    return out;
  }, { ids, re: o.expectedText.source, flags: o.expectedText.flags, rows: o.rows });
  await page.getByTestId(ids.input).focus();
  await page.keyboard.insertText(o.query);
  await page.waitForFunction(() => { const o = (window as unknown as { __t7?: { t1: number } }).__t7; return !!o && o.t1 !== 0; }, undefined, { timeout: 15_000 }).catch(() => undefined);
  const r = (await handle.jsonValue()) as { t0: number; t1: number };
  return r.t1 === 0 ? Number.POSITIVE_INFINITY : r.t1 - r.t0;
}

export async function boot7(page: Page, seed: T4Seed = t7Seed(), waitFor = true) {
  await page.addInitScript(installFakeBridge4, seed);
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
  if (waitFor) await expect.poll(async () => (await searchState(page)).indexedNotes, { timeout: 15_000 }).toBe(Object.values(seed.libraries).reduce((n, l) => n + Object.keys(l.files).filter((p) => /\.md$/i.test(p)).length, 0));
  return fake4(page);
}
