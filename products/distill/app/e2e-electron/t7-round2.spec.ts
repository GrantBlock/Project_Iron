// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gen5000 } from "../test/fixtures/gen-5000";
import { DOCS, N } from "../test/t7-fixtures";
import { activeTab, fullState, groupKeys, groupsLoc, openPalette, openSearch, quickInput, search, searchState } from "../test/t7-ui";
import { launch } from "./launch";

// T7 round 2 (Lydia, before the code), review r1 should-fix 1 and 3, in the real app (`xvfb-run -a pnpm e2e:electron`).
//  - should-fix 3: the notes of a Local library whose folder is gone are flagged in the results and a click says why instead of doing nothing;
//  - should-fix 1: a 5,000-note library on disk, the tree visible (no panel), the app stays responsive while it is read, and the index completes.
// Contract: test/T7-CONTRACT.md "Round 2". Suites one at a time.
test.describe.configure({ timeout: 180_000 });

const LOCAL_ID = "lib-local";
const SHOP_ID = "lib-shop";
type Session = Awaited<ReturnType<typeof launch>>;
const put = (root: string, p: string, v: string) => {
  mkdirSync(dirname(join(root, p)), { recursive: true });
  writeFileSync(join(root, p), v);
};

/** A device with Local libraries on real folders (id -> name, files). */
async function device(local: Record<string, { name: string; files: Record<string, string> }>) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t7r2-e2e-")));
  const userData = join(home, "user-data");
  mkdirSync(userData, { recursive: true });
  const roots: Record<string, string> = {};
  const libraries: unknown[] = [];
  for (const [id, l] of Object.entries(local)) {
    const root = join(home, l.name);
    roots[id] = root;
    mkdirSync(root, { recursive: true });
    for (const [p, v] of Object.entries(l.files)) put(root, p, v);
    libraries.push({ id, name: l.name, root, scope: "local", isObsidianVault: false });
  }
  writeFileSync(join(userData, "libraries.json"), JSON.stringify({ version: 1, libraries }));
  const errors: string[] = [];
  let session: Session | null = null;
  let page!: Page;
  const start = async () => {
    session = await launch({ home });
    page = await session.app.firstWindow();
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
    return page;
  };
  const stop = async () => {
    await session?.close({ keep: true });
    session = null;
  };
  const cleanup = async () => {
    await session?.close().catch(() => undefined);
    rmSync(home, { recursive: true, force: true });
  };
  return { home, roots, errors, start, stop, cleanup, page: () => page };
}

const docsOf = (lib: string) => Object.fromEntries(DOCS.filter((d) => d.library === lib).map((d) => [d.path, d.text]));
const reachable = (page: Page, id: string) =>
  page.evaluate((i) => ((window as unknown as { __distill: { state: () => { libraries: { id: string; reachable: boolean }[] } } }).__distill.state().libraries.find((l) => l.id === i) ?? { reachable: null }).reachable, id);
const ready = (page: Page, n: number, timeout = 30_000) => expect.poll(async () => (await searchState(page)).indexedNotes, { timeout, intervals: [200] }).toBe(n);

test.describe("[T7-r2-3] notes of an unreachable Local library", () => {
  test("flagged `unreachable` in the results (the reachable ones are not), and a click or Enter opens no tab and says why in the panel", async () => {
    const d = await device({ [LOCAL_ID]: { name: "Plant Notes", files: docsOf(LOCAL_ID) }, [SHOP_ID]: { name: "Shop notes", files: docsOf(SHOP_ID) } });
    try {
      let page = await d.start();
      const total = DOCS.filter((x) => x.scope === "local").length;
      await ready(page, total);
      await expect.poll(async () => { try { return statSync(join(d.home, "user-data", "search-index", "index.json")).size > 0; } catch { return false; } }, { timeout: 20_000 }).toBe(true);
      await d.stop();
      renameSync(d.roots[SHOP_ID]!, `${d.roots[SHOP_ID]}-unplugged`); // an unplugged drive
      page = await d.start();
      await expect.poll(async () => await reachable(page, SHOP_ID), { timeout: 15_000 }).toBe(false);
      expect(await reachable(page, LOCAL_ID)).toBe(true);
      await openSearch(page);
      await search(page, "guide");
      // The notes of the missing library are still found (what the index holds), flagged, and the others are not.
      await expect.poll(async () => (await groupKeys(page)).includes(N.S1), { timeout: 15_000 }).toBe(true);
      const flags = async () =>
        groupsLoc(page).evaluateAll((els) =>
          els.map((g) => ({ key: `${g.getAttribute("data-library")}:${g.getAttribute("data-path")}`, attr: g.getAttribute("data-unreachable"), flag: (g.querySelector('[data-testid="unreachable-flag"]') as HTMLElement | null)?.innerText.trim() ?? null, offlineFlag: !!g.querySelector('[data-testid="offline-flag"]') })),
        );
      const rows = await flags();
      const shop = rows.filter((r) => r.key.startsWith(`${SHOP_ID}:`));
      const plant = rows.filter((r) => r.key.startsWith(`${LOCAL_ID}:`));
      expect(shop.map((r) => r.key).sort()).toEqual([N.S1, N.S3].sort());
      expect(plant.length).toBeGreaterThan(0);
      for (const r of shop) {
        expect(r.attr, r.key).toBe("true");
        expect(r.flag, r.key).toBe("unreachable");
        expect(r.offlineFlag, `${r.key}: offline-flag is for a Shared host that is down`).toBe(false);
      }
      for (const r of plant) {
        expect(r.attr, r.key).toBeNull();
        expect(r.flag, r.key).toBeNull();
      }
      // A click on the title: no tab, a notice in the panel naming the library and saying it is not reachable.
      const tabsBefore = (await fullState(page)).tabs.length;
      const notice = page.getByTestId("search-panel").getByTestId("search-notice");
      await expect(notice).toHaveCount(0);
      await page.locator(`[data-testid="result-group"][data-library="${SHOP_ID}"][data-path="Printers/Filament.md"]`).getByTestId("result-title").click();
      await expect(notice).toBeVisible({ timeout: 5000 });
      await expect(notice).toContainText("Shop notes");
      await expect(notice).toContainText(/not reachable/i);
      expect((await fullState(page)).tabs).toHaveLength(tabsBefore);
      // A click on a match line says the same.
      await page.getByTestId("search-input").fill("guide tube");
      await expect.poll(async () => (await groupKeys(page)).includes(N.S1), { timeout: 10_000 }).toBe(true);
      await page.locator(`[data-testid="result-group"][data-library="${SHOP_ID}"][data-path="Printers/Filament.md"]`).getByTestId("result-line").first().click();
      await expect(notice).toContainText(/not reachable/i);
      expect((await fullState(page)).tabs).toHaveLength(tabsBefore);
      // Enter on the active (first) result, when it is an unreachable one, is the same: narrow the results to the Shop notes.
      await page.getByTestId("search-input").fill("filament");
      await expect.poll(async () => groupKeys(page), { timeout: 10_000 }).toEqual([N.S1]);
      await page.getByTestId("search-input").press("Enter");
      await expect(notice).toContainText(/not reachable/i);
      expect((await fullState(page)).tabs).toHaveLength(tabsBefore);
      // A reachable note still opens as before.
      await search(page, "psk");
      await expect.poll(async () => groupKeys(page), { timeout: 10_000 }).toEqual([N.L1]);
      await page.getByTestId("search-input").press("Enter");
      await expect.poll(async () => (await activeTab(page))?.path ?? null).toBe("Projects/Pump skid notes.md");
      await d.stop();

      // The drive is back: no flag, and the note opens.
      renameSync(`${d.roots[SHOP_ID]}-unplugged`, d.roots[SHOP_ID]!);
      page = await d.start();
      await ready(page, total);
      await openSearch(page);
      await search(page, "filament");
      await expect.poll(async () => groupKeys(page), { timeout: 10_000 }).toEqual([N.S1]);
      await expect(page.locator('[data-testid="unreachable-flag"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="result-group"][data-unreachable]')).toHaveCount(0);
      await page.getByTestId("search-input").press("Enter");
      await expect.poll(async () => (await activeTab(page))?.path ?? null).toBe("Printers/Filament.md");
      expect(d.errors, "console errors").toEqual([]);
    } finally {
      await d.cleanup();
    }
  });

  test("Quick open flags the notes of an unreachable Local library too, and Enter on one opens nothing and says why", async () => {
    const d = await device({ [LOCAL_ID]: { name: "Plant Notes", files: docsOf(LOCAL_ID) }, [SHOP_ID]: { name: "Shop notes", files: docsOf(SHOP_ID) } });
    try {
      let page = await d.start();
      await ready(page, DOCS.filter((x) => x.scope === "local").length);
      await expect.poll(() => existsSync(join(d.home, "user-data", "search-index", "index.json")), { timeout: 20_000 }).toBe(true);
      await d.stop();
      renameSync(d.roots[SHOP_ID]!, `${d.roots[SHOP_ID]}-unplugged`);
      page = await d.start();
      await expect.poll(async () => await reachable(page, SHOP_ID), { timeout: 15_000 }).toBe(false);
      await openPalette(page);
      await quickInput(page).fill("filament");
      const row = page.locator(`[data-testid="quick-row"][data-library="${SHOP_ID}"][data-path="Printers/Filament.md"]`);
      await expect(row).toBeVisible({ timeout: 15_000 });
      await expect(row.getByTestId("unreachable-flag")).toHaveText("unreachable");
      await expect(row.getByTestId("offline-flag")).toHaveCount(0);
      await quickInput(page).press("Enter");
      await expect(page.getByTestId("quick-notice")).toContainText(/not reachable/i);
      expect((await fullState(page)).tabs).toHaveLength(0);
      expect(readdirSync(d.roots[LOCAL_ID]!).length).toBeGreaterThan(0);
    } finally {
      await d.cleanup();
    }
  });
});

// ---- should-fix 1 ---------------------------------------------------------------------------------------------------------
// Thresholds (A, from Farengar's r1 figures: panel-open build had worst gap 181 ms and typing 56-108 ms; before the fix, tree visible, gaps were 0.8-2.3 s):
const MAX_GAP_MS = 500; // the longest stretch in which the page's main thread did not run a 10 ms timer, over the whole observation
const MAX_KEY_MS = 300; // from a key press in Quick open to the frame that shows it (the box's value painted), worst of the presses
const OBSERVE_MS = 45_000; // how long the app is watched and typed into while it is still reading the library (it is reading for minutes before the fix)

test.describe("[T7-r2-1] a 5,000-note library read with the tree visible", () => {
  test("start-up with the tree visible stays responsive while the library is read (typing in Quick open, no long gaps), and the index completes", async () => {
    test.setTimeout(900_000);
    const g = gen5000();
    const d = await device({ "lib-big": { name: "Big library", files: Object.fromEntries(g.notes.map((n) => [n.path, n.text])) } });
    try {
      const page = await d.start();
      // The tree is what is shown (no search panel): the library row and its folders are there.
      await expect(page.getByTestId("library-lib-big")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("search-panel")).toHaveCount(0);
      expect((await searchState(page)).indexedNotes, "the observation must start while the library is still being read").toBeLessThan(5000);
      // A probe in the page: a 10 ms timer, and the longest gap between two of its runs.
      await page.evaluate(() => {
        const w = window as unknown as { __gap: { max: number; last: number; n: number } };
        w.__gap = { max: 0, last: performance.now(), n: 0 };
        setInterval(() => {
          const now = performance.now();
          w.__gap.max = Math.max(w.__gap.max, now - w.__gap.last);
          w.__gap.last = now;
          w.__gap.n++;
        }, 10);
      });
      await openPalette(page);
      const box = quickInput(page);
      await box.focus();
      const keyMs: number[] = [];
      const t0 = Date.now();
      let presses = 0;
      // Press, then wait for the box to hold the change and two animation frames to pass; the time is from the keydown.
      for (let i = 0; Date.now() - t0 < OBSERVE_MS; i++) {
        await page.evaluate(() => {
          const w = window as unknown as { __k: { t: number; ms: number } };
          const input = document.querySelector('[data-testid="quick-input"]') as HTMLInputElement;
          w.__k = { t: 0, ms: -1 };
          input.addEventListener("keydown", () => { w.__k.t = performance.now(); }, { once: true, capture: true });
          const before = input.value;
          const poll = () => {
            if (input.value !== before) requestAnimationFrame(() => requestAnimationFrame(() => { w.__k.ms = performance.now() - w.__k.t; }));
            else setTimeout(poll, 0);
          };
          poll();
        });
        await page.keyboard.press(i % 7 === 6 ? "Backspace" : "abcdefghij"[i % 10]!);
        await page.waitForFunction(() => (window as unknown as { __k: { ms: number } }).__k.ms >= 0, undefined, { timeout: 60_000 });
        keyMs.push(await page.evaluate(() => (window as unknown as { __k: { ms: number } }).__k.ms));
        presses++;
        await page.waitForTimeout(150);
      }
      const gap = await page.evaluate(() => (window as unknown as { __gap: { max: number; n: number } }).__gap);
      const worstKey = Math.max(...keyMs);
      expect(worstKey, `worst keypress-to-render ${Math.round(worstKey)} ms over ${presses} presses (${keyMs.map(Math.round).join(", ")})`).toBeLessThanOrEqual(MAX_KEY_MS);
      expect(gap.max, `longest main-thread gap ${Math.round(gap.max)} ms (timer ran ${gap.n} times)`).toBeLessThanOrEqual(MAX_GAP_MS);
      expect(presses, `only ${presses} key presses were answered in ${OBSERVE_MS} ms`).toBeGreaterThan(20);
      // The index completes (A: in 15 minutes here; the budget of this ticket is the responsiveness, not the build time).
      await page.keyboard.press("Escape");
      await ready(page, 5000, 800_000);
      expect((await searchState(page)).source).toBe("files");
      await openSearch(page);
      await search(page, g.titleNeedle);
      await expect.poll(async () => (await searchState(page)).results, { timeout: 10_000 }).toBe(g.titleNeedleCount);
      expect(d.errors, "console errors").toEqual([]);
    } finally {
      await d.cleanup();
    }
  });
});
