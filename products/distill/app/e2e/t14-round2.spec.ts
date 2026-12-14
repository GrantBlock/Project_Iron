// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { fake4, installFakeBridge4, type T4Seed } from "../test/t4-fake-bridge";
import { installT14, t14, type T14Options } from "../test/t14-fake-bridge";
import { installT8Sync, type T8Snapshot } from "../test/t8-fake-bridge";
import { SHARED, WIN_MINE, WIN_PATH, WIN_REQUEST } from "../test/t8-fixtures";
import { CHANGED, DEFAULTS } from "../test/t14-fixtures";

// T14 round 2 (Lydia, before the code), review r1: must-fix 1 at the page (a load that did not read the real file is read-only), should-fix 1 and
// 4 (colour contrast of the scope badge and the Synced pill on every ground and theme), should-fix 2 (a folder that failed to list is retried and
// says so). Browser build on the fake bridge (`pnpm e2e`). Contract: test/T14-CONTRACT.md "Round 2". Waits are polls.
test.use({ viewport: { width: 1600, height: 1000 }, actionTimeout: 15_000 });

type Hooked = { __distill?: { state?: () => { settings: typeof DEFAULTS & Record<string, unknown>; settingsNotice: string | null } } };
const id = (page: Page, name: string) => page.getByTestId(name);
const noteRow = (page: Page, lib: string, path: string) => page.locator(`[data-testid="tree-item"][data-library="${lib}"][data-path="${path}"]`).getByTestId("note-row");
const ALPHA = "# Alpha\n\nFirst note text here.\n";
const seed = (): T4Seed => ({
  libraries: [
    { id: "lib-local", name: "Plant Notes", scope: "local", files: { "Alpha.md": ALPHA, "Beta.md": "# Beta\n\nSecond note text.\n" } },
    { id: SHARED.id, name: SHARED.name, scope: "shared", files: { [WIN_PATH]: WIN_MINE } },
  ],
  host: "online",
});
const ONLINE: T8Snapshot = { state: "online", queued: 0, conflicts: [] };
const withTheme = (mode: string, aura = "sage") => ({ ...CHANGED, defaultScope: "shared", netting: { host: "" }, claudeConnection: { enabled: false }, editor: DEFAULTS.editor, pen: DEFAULTS.pen, theme: { mode, aura } });

/** Wraps `settings.load` after installT14: the first `fail` calls reject ("reject") or never answer ("hang"); the rest answer. Counts calls in window.__loadCalls. */
function installLoadFailure(o: { mode: "reject" | "hang"; fail: number }): void {
  const w = window as unknown as { distill: { settings: { load: () => Promise<unknown> } }; __loadCalls: number };
  const real = w.distill.settings.load.bind(w.distill.settings);
  w.__loadCalls = 0;
  w.distill.settings.load = () => {
    const n = ++w.__loadCalls;
    if (n <= o.fail) return o.mode === "reject" ? Promise.reject(new Error("EACCES: settings could not be read")) : new Promise(() => undefined);
    return real();
  };
}

async function boot(page: Page, o: { t14?: T14Options; loadFailure?: { mode: "reject" | "hang"; fail: number }; sync?: T8Snapshot; seedOverride?: T4Seed; wrapList?: boolean } = {}) {
  await page.addInitScript(installFakeBridge4, o.seedOverride ?? seed());
  await page.addInitScript(installT8Sync, { request: WIN_REQUEST, snapshot: o.sync ?? ONLINE });
  await page.addInitScript(installT14, o.t14 ?? {});
  if (o.loadFailure) await page.addInitScript(installLoadFailure, o.loadFailure);
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function", undefined, { timeout: 20_000 });
}
const loadCalls = (page: Page) => page.evaluate(() => (window as unknown as { __loadCalls: number }).__loadCalls);

// ---------------------------------------------------------------------------------------------------------------------------------------------
test.describe("[T14 r2] must-fix 1: a settings load that did not read the real file is read-only", () => {
  for (const mode of ["reject", "hang"] as const) {
    test(`load ${mode === "reject" ? "refused (EACCES)" : "not answered within the 4 s wait"}: a notice is visible, Save is refused, the Appearance theme click saves nothing, the real file stays as it was; the retry that succeeds lifts it`, async ({ page }) => {
      test.setTimeout(90_000);
      const real = withTheme("dark", "moss");
      await boot(page, { t14: { stored: real }, loadFailure: { mode, fail: 2 } });
      const h = t14(page);

      // The page started with the defaults and says why; Settings is read-only. The first automatic retry comes 3 s after the failure at the earliest (A).
      await id(page, "open-settings").click();
      await expect(id(page, "settings-view")).toBeVisible();
      const ro = id(page, "settings-readonly");
      await expect(ro).toBeVisible();
      {
        await expect(ro).toHaveAttribute("role", "alert");
        await expect(ro).toContainText(/could not be read/i);
        await expect(ro).toContainText(/nothing (will be|is|was) saved|read-only|not saved/i);
        // Save is refused: disabled, or clicking it shows the notice and writes nothing.
        const save = id(page, "settings-save");
        await id(page, "setting-font-size").fill("20").catch(() => undefined);
        if (await save.isEnabled()) await save.click();
        expect(await h.stored(), "the real file (the fake's stored settings) is unchanged by a refused Save").toEqual(real);
        await expect(ro).toBeVisible();
        await id(page, "settings-close").click();
        // The Appearance dialog's theme save is refused too.
        await page.getByRole("button", { name: "Appearance" }).click();
        await page.getByRole("dialog", { name: "Appearance" }).getByRole("button", { name: "Light", exact: true }).click();
        expect(await h.stored(), "a theme click must not write the defaults over the real file").toEqual(real);
        await page.getByRole("dialog", { name: "Appearance" }).getByRole("button", { name: "Close" }).click();
        await id(page, "open-settings").click();
        // The retry: the button if there is one, else the automatic retry. Either way it lifts within 30 s.
        const retry = id(page, "settings-retry");
        if (await retry.isVisible()) await retry.click();
      }
      await expect(ro, "once a load succeeds the read-only state is gone").toHaveCount(0, { timeout: 30_000 });
      expect(await loadCalls(page), "the load was asked again").toBeGreaterThanOrEqual(2);
      expect(await h.stored(), "nothing was written while it was read-only").toEqual(real);
      const s = await page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
      expect(s.settings.theme, "the real values are in use after the retry").toEqual({ mode: "dark", aura: "moss" });
      // Settings shows the real values and Save works again.
      await expect(id(page, "theme-dark")).toBeChecked();
      await expect(id(page, "setting-aura")).toHaveValue("moss");
      await id(page, "setting-font-size").fill("21");
      await id(page, "settings-save").click();
      await expect(id(page, "settings-saved")).toBeVisible();
      expect(((await h.stored()) as { editor: { fontSize: number } }).editor.fontSize).toBe(21);
    });
  }

  test("a load that never works keeps Settings read-only (a refused Save never reaches the file) and the retry is bounded, not a tight loop", async ({ page }) => {
    test.setTimeout(60_000);
    const real = withTheme("light");
    await boot(page, { t14: { stored: real }, loadFailure: { mode: "reject", fail: 1_000_000 } });
    const h = t14(page);
    await id(page, "open-settings").click();
    await expect(id(page, "settings-readonly")).toBeVisible();
    await id(page, "setting-font-size").fill("19");
    const save = id(page, "settings-save");
    if (await save.isEnabled()) await save.click();
    await expect(id(page, "settings-readonly")).toBeVisible();
    expect(await h.stored()).toEqual(real);
    expect((await h.saves()).filter((s) => JSON.stringify(s.settings) !== JSON.stringify(real)).length, "no Save of other values was sent while read-only").toBe(0);
    await page.waitForTimeout(8000);
    const calls = await loadCalls(page);
    expect(calls, "retried at least once").toBeGreaterThanOrEqual(2);
    expect(calls, "bounded (backoff), at most 12 loads in about 12 s").toBeLessThanOrEqual(12);
    expect(await h.stored()).toEqual(real);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
/** Contrast (WCAG) of an element's text against the ground behind it, from computed styles; and of the element's own background when it has one. */
function installContrast(): void {
  const w = window as unknown as { __contrast: unknown };
  type RGBA = [number, number, number, number];
  const parse = (css: string): RGBA => {
    let m = /^rgba?\(([^)]+)\)$/.exec(css.trim());
    if (m) {
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return [p[0], p[1], p[2], p[3] ?? 1];
    }
    m = /^color\(srgb ([^)]+)\)$/.exec(css.trim());
    if (m) {
      const p = m[1].split(/[ /]+/).filter(Boolean).map(Number);
      return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] ?? 1];
    }
    throw new Error(`cannot parse colour ${css}`);
  };
  const over = (top: RGBA, below: RGBA): RGBA => {
    const a = top[3] + below[3] * (1 - top[3]);
    if (a === 0) return [0, 0, 0, 0];
    return [0, 1, 2].map((i) => (top[i] * top[3] + below[i] * below[3] * (1 - top[3])) / a).concat(a) as RGBA;
  };
  const lum = (c: RGBA) => {
    const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a: RGBA, b: RGBA) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  /** The colour a pixel behind `el`'s content has: its own and its ancestors' backgrounds, composited, over white. */
  const ground = (el: Element): RGBA => {
    const layers: RGBA[] = [];
    for (let e: Element | null = el; e; e = e.parentElement) layers.push(parse(getComputedStyle(e).backgroundColor));
    return layers.reduceRight((acc, l) => over(l, acc), [255, 255, 255, 1] as RGBA);
  };
  w.__contrast = {
    text(sel: string) {
      const el = document.querySelector(sel);
      if (!el) return null;
      const fg = over(parse(getComputedStyle(el).color), ground(el));
      return { ratio: ratio(fg, ground(el)), ground: lum(ground(el)), ink: lum(fg), size: parseFloat(getComputedStyle(el).fontSize), weight: getComputedStyle(el).fontWeight };
    },
  };
}
type Contrast = { ratio: number; ground: number; ink: number; size: number; weight: string } | null;
const contrast = (page: Page, sel: string) => page.evaluate((s) => (window as unknown as { __contrast: { text(s: string): Contrast } }).__contrast.text(s), sel);

const GROUNDS = ["sage", "stone", "slate", "ash", "umber", "cobalt", "bone", "moss", "jade", "linen", "fog", "olive", "lichen", "paper"];
const SCOPE = '[data-testid="statusbar-scope"]';
const PILL = '[data-testid="sync-pill"]';

async function openAlpha(page: Page) {
  await noteRow(page, "lib-local", "Alpha.md").click();
  await expect(id(page, "statusbar-scope")).toBeVisible();
}

test.describe("[T14 r2] should-fix 1 and 4: scope badge and Synced pill contrast, computed from the styles", () => {
  test("the scope badge (LOCAL) has contrast of at least 4.5:1 on its bar on every one of the 14 Aura grounds", async ({ page }) => {
    await page.addInitScript(installContrast);
    await boot(page, { t14: { stored: withTheme("aura", "sage") } });
    await expect(noteRow(page, "lib-local", "Alpha.md")).toBeVisible();
    await openAlpha(page);
    const failing: string[] = [];
    for (const g of GROUNDS) {
      await page.evaluate((x) => (document.documentElement.dataset.auraTheme = x), g);
      const c = await contrast(page, SCOPE);
      expect(c, g).not.toBeNull();
      if (c && c.ratio < 4.5) failing.push(`${g} ${c.ratio.toFixed(2)}`);
    }
    expect(failing, "grounds under 4.5:1 (ground and ratio)").toEqual([]);
  });

  test("the scope badge of a SHARED note has 4.5:1 on every Aura ground too", async ({ page }) => {
    await page.addInitScript(installContrast);
    await boot(page, { t14: { stored: withTheme("aura", "sage") } });
    await noteRow(page, SHARED.id, WIN_PATH).click();
    await expect(id(page, "statusbar-scope")).toHaveText(/SHARED/);
    const failing: string[] = [];
    for (const g of GROUNDS) {
      await page.evaluate((x) => (document.documentElement.dataset.auraTheme = x), g);
      const c = await contrast(page, SCOPE);
      if (!c || c.ratio < 4.5) failing.push(`${g} ${c ? c.ratio.toFixed(2) : "missing"}`);
    }
    expect(failing).toEqual([]);
  });

  for (const mode of ["light", "dark"] as const) {
    test(`the scope badge has at least 4.5:1 on the ${mode} theme`, async ({ page }) => {
      await page.addInitScript(installContrast);
      await boot(page, { t14: { stored: withTheme(mode) } });
      await openAlpha(page);
      await expect(page.locator("html")).toHaveAttribute("data-app-theme", mode);
      const c = await contrast(page, SCOPE);
      expect(c!.ratio).toBeGreaterThanOrEqual(4.5);
    });
  }

  test("the Synced pill's text has at least 4.5:1 on its own ground in Light, Dark and on every Aura ground", async ({ page }) => {
    await page.addInitScript(installContrast);
    await boot(page, { t14: { stored: withTheme("aura", "sage") } });
    await expect(id(page, "sync-pill")).toHaveAttribute("data-state", "online");
    const failing: string[] = [];
    for (const g of GROUNDS) {
      await page.evaluate((x) => (document.documentElement.dataset.auraTheme = x), g);
      const c = await contrast(page, PILL);
      if (!c || c.ratio < 4.5) failing.push(`aura ${g} ${c ? c.ratio.toFixed(2) : "missing"}`);
    }
    for (const mode of ["light", "dark"]) {
      await page.evaluate((x) => (document.documentElement.dataset.appTheme = x), mode);
      const c = await contrast(page, PILL);
      if (!c || c.ratio < 4.5) failing.push(`${mode} ${c ? c.ratio.toFixed(2) : "missing"}`);
    }
    expect(failing).toEqual([]);
  });

  test("the Synced pill has a dark-theme value: on the Dark theme its ground is dark (not the light #DDE8E6 patch) and its text is light; Light keeps the design's pill", async ({ page }) => {
    await page.addInitScript(installContrast);
    await boot(page, { t14: { stored: withTheme("dark") } });
    await expect(id(page, "sync-pill")).toHaveAttribute("data-state", "online");
    await expect(page.locator("html")).toHaveAttribute("data-app-theme", "dark");
    const dark = await page.evaluate((sel) => {
      const el = document.querySelector(sel)!;
      return { bg: getComputedStyle(el).backgroundColor, fg: getComputedStyle(el).color };
    }, PILL);
    expect(dark.bg).not.toBe("rgb(221, 232, 230)");
    const c = (await contrast(page, PILL))!;
    expect(c.ground, "pill ground luminance on Dark").toBeLessThan(0.2);
    expect(c.ink, "pill text luminance on Dark").toBeGreaterThan(0.4);
    expect(c.ratio).toBeGreaterThanOrEqual(4.5);
    await page.evaluate(() => (document.documentElement.dataset.appTheme = "light"));
    const light = await page.evaluate((sel) => getComputedStyle(document.querySelector(sel)!).backgroundColor, PILL);
    expect(light, "the design's Synced ground on Light is unchanged").toBe("rgb(221, 232, 230)");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
/** After installFakeBridge4: the first `fail` listings of `library` at its root reject (a share that is away, a disk that is back later); counts every root listing. */
function installListFailure(o: { library: string; fail: number }): void {
  const w = window as unknown as { distill: { store: { list: (lib: string, folder: string) => Promise<unknown> } }; __rootLists: number[] };
  const real = w.distill.store.list.bind(w.distill.store);
  w.__rootLists = [];
  const t0 = performance.now();
  w.distill.store.list = (lib: string, folder: string) => {
    if (lib === o.library && folder === "") {
      w.__rootLists.push(Math.round(performance.now() - t0));
      if (w.__rootLists.length <= o.fail) return Promise.reject(new Error("io: the folder could not be listed"));
    }
    return real(lib, folder);
  };
}
const rootLists = (page: Page) => page.evaluate(() => (window as unknown as { __rootLists: number[] }).__rootLists);
const listError = (page: Page, lib: string) => page.locator(`[data-testid="library-list-error"][data-library="${lib}"]`);

test.describe("[T14 r2] should-fix 2: a folder that failed to list is retried with backoff and says so", () => {
  test("two transient failures: a visible 'Could not list <library>' shows while it fails, the folder is asked again by itself and its notes appear; the message goes", async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript(installFakeBridge4, seed());
    await page.addInitScript(installListFailure, { library: "lib-local", fail: 2 });
    await page.addInitScript(installT8Sync, { request: WIN_REQUEST, snapshot: ONLINE });
    await page.addInitScript(installT14, {});
    await page.goto("/");
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    const err = listError(page, "lib-local");
    await expect(err).toBeVisible({ timeout: 10_000 });
    await expect(err).toContainText(/could not list/i);
    await expect(err).toContainText("Plant Notes");
    await expect(noteRow(page, "lib-local", "Alpha.md"), "found again without a restart").toBeVisible({ timeout: 25_000 });
    await expect(err).toHaveCount(0);
    const times = await rootLists(page);
    expect(times.length, "two failures and then one good listing, a few more at most").toBeGreaterThanOrEqual(3);
    expect(times.length).toBeLessThanOrEqual(8);
    expect(times[1] - times[0], "no tight loop: the first retry waits (at least 300 ms)").toBeGreaterThanOrEqual(300);
    expect(times[2] - times[1], "backoff: the second wait is not shorter than the first").toBeGreaterThanOrEqual(times[1] - times[0] - 150);
  });

  test("a folder that never lists: the message stays, retries are bounded (backoff, no tight loop), the page stays responsive", async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript(installFakeBridge4, seed());
    await page.addInitScript(installListFailure, { library: "lib-local", fail: 1_000_000 });
    await page.addInitScript(installT8Sync, { request: WIN_REQUEST, snapshot: ONLINE });
    await page.addInitScript(installT14, {});
    await page.goto("/");
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(listError(page, "lib-local")).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(10_000);
    await expect(listError(page, "lib-local")).toBeVisible();
    const times = await rootLists(page);
    expect(times.length, "retried by itself").toBeGreaterThanOrEqual(2);
    expect(times.length, "at most 10 listings in about 20 s").toBeLessThanOrEqual(10);
    // The rest of the app is alive: Shared still lists, and opening Settings works.
    await expect(noteRow(page, SHARED.id, WIN_PATH)).toBeVisible();
    await id(page, "open-settings").click();
    await expect(id(page, "settings-view")).toBeVisible();
    void fake4;
  });
});
