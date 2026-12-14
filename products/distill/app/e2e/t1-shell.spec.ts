// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// T1 acceptance (Lydia, written before the app): the Distill shell in the browser build (`pnpm e2e`,
// playwright.config.ts as Collide's/Jolt's: Vite dev server, baseURL http://localhost:1420, chromium).
// The exact selectors, test ids and hook fields are listed in test/CONTRACT-TESTS.md.

const designFile = (...p: string[]) => fileURLToPath(new URL(`../../../../design/app-icons/Distill/${p.join("/")}`, import.meta.url));
const MARK_PATHS = [...readFileSync(designFile("black-on-transparent", "distill-icon-512.svg"), "utf8").matchAll(/<path\b[^>]*?\sd="([^"]+)"/g)].map((m) => m[1]);

type Col = "expanded" | "collapsed";
type State = {
  version: number;
  platform: string;
  theme: string;
  aura: string;
  accent: string;
  columns: { left: Col; right: Col };
  tabs: unknown[];
  activeTab: unknown;
  syncState: string;
};
type Hooked = { __distill?: { state?: () => State } };

async function openShell(page: Page, path = "/") {
  await page.goto(path);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
}
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());

/** Theme through the documented pref, set before the app's scripts run. */
async function useTheme(page: Page, theme: "light" | "dark" | "aura") {
  await page.addInitScript((t) => {
    localStorage.setItem("distill.theme", t);
  }, theme);
}

/** Every visible mark in the header, with its colours. */
async function headerMarks(page: Page) {
  const marks = page.locator('[data-testid="app-header"] [data-testid="distill-mark"]');
  const n = await marks.count();
  const out: { tag: string; fillAttr: string | null; viewBox: string | null; d: (string | null)[]; color: string; fill: string; pathFills: string[]; parent: string }[] = [];
  for (let i = 0; i < n; i++) {
    const m = marks.nth(i);
    if (!(await m.isVisible())) continue;
    const b = await m.boundingBox();
    if (!b || b.width === 0 || b.height === 0) continue;
    out.push(
      await m.evaluate((svg) => ({
        tag: svg.localName,
        fillAttr: svg.getAttribute("fill"),
        viewBox: svg.getAttribute("viewBox"),
        d: Array.from(svg.querySelectorAll("path")).map((p) => p.getAttribute("d")),
        color: getComputedStyle(svg).color,
        fill: getComputedStyle(svg).fill,
        pathFills: Array.from(svg.querySelectorAll("path")).map((p) => getComputedStyle(p).fill),
        parent: getComputedStyle(svg.parentElement!).color,
      })),
    );
  }
  return out;
}

/** The three columns, as laid out (document order), with width. */
async function columns(page: Page) {
  return page.locator("[data-col]").evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { col: e.getAttribute("data-col"), x: r.x, width: r.width, height: r.height };
    }),
  );
}
const widthOf = async (page: Page, col: string) => {
  const c = (await columns(page)).find((x) => x.col === col);
  expect(c, `column ${col}`).toBeDefined();
  return c!.width;
};

test.describe("T1 shell (desktop 1440 x 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the default theme is the Collide default (system, Sage) with the slate accent #5C7474", async ({ page }) => {
    await openShell(page);
    const s = await state(page);
    expect(s.theme).toBe("system");
    expect(s.aura).toBe("sage");
    expect(s.accent.toUpperCase()).toBe("#5C7474");
    const css = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
    expect(css.toUpperCase()).toBe("#5C7474");
  });

  test("the accent stays #5C7474 in Light, Dark and Aura", async ({ browser }) => {
    for (const theme of ["light", "dark", "aura"] as const) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      try {
        await useTheme(page, theme);
        await openShell(page);
        const s = await state(page);
        expect(s.theme, `the ${theme} pref is applied`).toBe(theme);
        expect(s.accent.toUpperCase(), theme).toBe("#5C7474");
        const css = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
        expect(css.toUpperCase(), `${theme}: --accent`).toBe("#5C7474");
      } finally {
        await context.close();
      }
    }
  });

  test("__distill.state() is version 1 with the T1 fields, a fresh plain object each call", async ({ page }) => {
    await openShell(page);
    const s = await state(page);
    expect(s.version).toBe(1);
    for (const k of ["version", "platform", "theme", "aura", "accent", "columns", "tabs", "activeTab", "syncState"]) expect(s).toHaveProperty(k);
    expect(["desktop", "web"]).toContain(s.platform);
    expect(s.columns).toEqual({ left: "expanded", right: "expanded" });
    expect(s.tabs).toEqual([]);
    expect(s.activeTab).toBeNull();
    expect(s.syncState).toBe("no-host");

    const fresh = await page.evaluate(() => {
      const hook = (window as unknown as Hooked).__distill!;
      const a = hook.state!();
      const b = hook.state!();
      const plain = Object.getPrototypeOf(a) === Object.prototype && JSON.stringify(a) === JSON.stringify(JSON.parse(JSON.stringify(a)));
      const distinct = a !== b && a.columns !== b.columns && a.tabs !== b.tabs;
      // Changing a copy never changes the app.
      a.columns.left = "changed" as never;
      a.tabs.push("x");
      a.theme = "changed";
      a.syncState = "changed";
      a.activeTab = 3;
      const c = hook.state!();
      return { plain, distinct, untouched: c.columns.left === "expanded" && c.tabs.length === 0 && c.theme === "system" && c.syncState === "no-host" && c.activeTab === null };
    });
    expect(fresh).toEqual({ plain: true, distinct: true, untouched: true });
  });

  test("the hook is read only: it has state() and nothing that writes", async ({ page }) => {
    await openShell(page);
    const keys = await page.evaluate(() => Object.keys((window as unknown as Hooked).__distill!).sort());
    expect(keys).toEqual(["state"]);
  });

  test("the mark is an inline currentColor <svg> with the design's path data, never an <img>", async ({ page }) => {
    await openShell(page);
    const marks = await headerMarks(page);
    expect(marks.length, "a visible Distill mark in the header").toBeGreaterThanOrEqual(1);
    expect(MARK_PATHS.length).toBeGreaterThanOrEqual(1);
    for (const m of marks) {
      expect(m.tag).toBe("svg");
      expect(m.fillAttr).toBe("currentColor");
      expect(m.viewBox).toBe("0 0 128 128");
      expect(m.d).toEqual(MARK_PATHS);
      // Paths take the svg's colour (no fixed black from the design file).
      for (const f of m.pathFills) expect(f).toBe(m.color);
    }
    const all = await page.locator('[data-testid="distill-mark"]').evaluateAll((els) => els.map((e) => [e.localName, e.getAttribute("fill")]));
    expect(all.length).toBeGreaterThanOrEqual(1);
    for (const [tag, fill] of all) expect([tag, fill]).toEqual(["svg", "currentColor"]);
    // No picture of the mark, and the coloured icon is for outside the app only.
    await expect(page.locator('img[src*="distill-icon"], img[src*="distill-mark"]')).toHaveCount(0);
    await expect(page.locator('img[src*="favicon"], img[src*="icon.png"], img[src*="icon.ico"]')).toHaveCount(0);
  });

  test("the mark takes the text colour of its parent in a light and a dark theme", async ({ browser }) => {
    const seen: Record<string, string> = {};
    for (const theme of ["light", "dark"] as const) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      try {
        await useTheme(page, theme);
        await openShell(page);
        expect((await state(page)).theme, `the ${theme} pref is applied`).toBe(theme);
        const marks = await headerMarks(page);
        expect(marks.length, `a visible header mark in ${theme}`).toBeGreaterThanOrEqual(1);
        for (const m of marks) {
          expect(m.color, `${theme}: mark colour = parent text colour`).toBe(m.parent);
          expect(m.fill, `${theme}: mark fill = its colour`).toBe(m.color);
        }
        seen[theme] = marks[0].color;
      } finally {
        await context.close();
      }
    }
    // The two themes really differ, so the mark followed the theme rather than a fixed colour.
    expect(seen.light).not.toBe(seen.dark);
  });

  test("Appearance switches to Dark, then Light, then Aura; the mark follows and state().theme follows", async ({ page }) => {
    await openShell(page);
    for (const [label, theme] of [["Dark", "dark"], ["Light", "light"], ["Aura", "aura"]] as const) {
      const appearance = page.getByRole("button", { name: "Appearance", exact: true });
      if (!(await page.getByRole("dialog", { name: "Appearance" }).isVisible())) await appearance.click();
      const dialog = page.getByRole("dialog", { name: "Appearance" });
      await dialog.getByRole("button", { name: label, exact: true }).click();
      await expect.poll(async () => (await state(page)).theme).toBe(theme);
      for (const m of await headerMarks(page)) expect(m.color).toBe(m.parent);
      expect((await state(page)).accent.toUpperCase()).toBe("#5C7474");
    }
  });

  test("columns run left, view, right, left to right", async ({ page }) => {
    await openShell(page);
    const cols = await columns(page);
    expect(cols.map((c) => c.col)).toEqual(["left", "view", "right"]);
    for (let i = 1; i < cols.length; i++) expect(cols[i].x, `${cols[i].col} is right of ${cols[i - 1].col}`).toBeGreaterThanOrEqual(cols[i - 1].x + cols[i - 1].width - 1);
    for (const c of cols) {
      expect(c.width, `${c.col} has width`).toBeGreaterThan(0);
      expect(c.height, `${c.col} has height`).toBeGreaterThan(100);
    }
  });

  test("left sidebar is 280 px, right sidebar 300 px", async ({ page }) => {
    await openShell(page);
    expect(await widthOf(page, "left")).toBeCloseTo(280, 0);
    expect(await widthOf(page, "right")).toBeCloseTo(300, 0);
    expect(await widthOf(page, "view")).toBeCloseTo(1440 - 280 - 300, 0);
  });

  test("both sidebars collapse to 44 px strips and expand again; state().columns follows", async ({ page }) => {
    await openShell(page);
    const left = page.getByTestId("collapse-left");
    const right = page.getByTestId("collapse-right");
    await expect(left).toHaveAttribute("aria-expanded", "true");
    await expect(right).toHaveAttribute("aria-expanded", "true");

    await left.click();
    await expect.poll(async () => (await state(page)).columns).toEqual({ left: "collapsed", right: "expanded" });
    await expect(left).toHaveAttribute("aria-expanded", "false");
    await expect.poll(() => widthOf(page, "left")).toBeCloseTo(44, 0);
    expect(await widthOf(page, "right")).toBeCloseTo(300, 0);

    await right.click();
    await expect.poll(async () => (await state(page)).columns).toEqual({ left: "collapsed", right: "collapsed" });
    await expect(right).toHaveAttribute("aria-expanded", "false");
    await expect.poll(() => widthOf(page, "right")).toBeCloseTo(44, 0);
    expect(await widthOf(page, "left")).toBeCloseTo(44, 0);
    // The viewing area takes the room; the order is unchanged.
    expect((await columns(page)).map((c) => c.col)).toEqual(["left", "view", "right"]);
    expect(await widthOf(page, "view")).toBeCloseTo(1440 - 88, 0);

    await left.click();
    await expect.poll(async () => (await state(page)).columns).toEqual({ left: "expanded", right: "collapsed" });
    await expect.poll(() => widthOf(page, "left")).toBeCloseTo(280, 0);
    await right.click();
    await expect.poll(async () => (await state(page)).columns).toEqual({ left: "expanded", right: "expanded" });
    await expect.poll(() => widthOf(page, "right")).toBeCloseTo(300, 0);
  });

  // CHANGED in T4 (Lydia; Grant-approved 2026-12-13, ISSUES 13): was "the header shows the mark, the name Distill, an empty tab strip,
  // + , Search and the sync pill" in one strip across the full window width. The common design (LeftNav.dc.html, TabBar.dc.html):
  // the mark and the name sit in the top row of the left sidebar and there is no full-width header; the tab strip, +, and the sync
  // pill head the viewing area; Search is a button of the left sidebar. Every element the old test required is still required.
  test("the top row of the left sidebar shows the mark and the name Distill; the tab strip, + and the sync pill head the viewing area; Search is in the left sidebar", async ({ page }) => {
    await openShell(page);
    const left = page.locator('[data-col="left"]');
    const bar = page.getByTestId("app-header");
    await expect(page.getByTestId("app-header")).toHaveCount(1);
    await expect(left.getByTestId("app-header")).toBeVisible();
    await expect(bar.getByTestId("distill-mark")).toBeVisible();
    await expect(bar).toContainText("Distill");
    await expect(bar.getByTestId("collapse-left")).toBeVisible();
    // The top row of the sidebar: at the top left, as wide as the sidebar, not the window.
    const b = await bar.boundingBox();
    expect(b!.y).toBeLessThanOrEqual(1);
    expect(b!.x).toBeLessThanOrEqual(1);
    expect(b!.width).toBeLessThanOrEqual(281);
    expect(b!.height).toBeGreaterThanOrEqual(32);
    expect(b!.height).toBeLessThanOrEqual(64);
    // No strip across the full width: nothing named header (or the top row) spans the window, and the pixel at the top over the
    // viewing area belongs to the tab strip, not to the sidebar.
    expect(await page.locator("header").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width).filter((w) => w > 700))).toEqual([]);
    const owner = await page.evaluate(() => {
      const el = document.elementFromPoint(900, 4);
      return { inLeft: !!el?.closest('[data-col="left"]'), inStrip: !!el?.closest('[role="tablist"]') };
    });
    expect(owner).toEqual({ inLeft: false, inStrip: true });
    // The tab strip heads the viewing area, right of the sidebar (design TabBar): empty, with + and the sync pill.
    const strip = page.getByRole("tablist");
    await expect(strip).toHaveCount(1);
    await expect(left.getByRole("tablist")).toHaveCount(0);
    await expect(page.getByRole("tab")).toHaveCount(0);
    const plus = page.getByRole("button", { name: "New tab" });
    const pill = page.getByTestId("sync-pill");
    await expect(plus).toBeVisible();
    await expect(pill).toHaveText("No Netting host");
    const sb = await strip.boundingBox();
    expect(sb!.y).toBeLessThanOrEqual(1);
    expect(sb!.x).toBeGreaterThanOrEqual(279);
    expect((await plus.boundingBox())!.x).toBeGreaterThanOrEqual(279);
    const pb = (await pill.boundingBox())!;
    expect(pb.x).toBeGreaterThanOrEqual(279);
    expect(pb.y).toBeLessThanOrEqual(44);
    await expect(left.getByRole("button", { name: "Search" })).toBeVisible();
    await expect(bar.getByRole("tablist")).toHaveCount(0);
    await expect(bar.getByTestId("sync-pill")).toHaveCount(0);
  });

  test("the left sidebar: Quick open, New note (disabled), LOCAL and SHARED with empty lines, Tags", async ({ page }) => {
    await openShell(page);
    const left = page.locator('[data-col="left"]');
    await expect(left.getByRole("button", { name: "Quick open" })).toBeVisible();
    await expect(left.getByRole("button", { name: "New note" })).toBeDisabled();
    await expect(left.getByRole("heading", { name: "LOCAL", exact: true })).toBeVisible();
    await expect(left.getByRole("heading", { name: "SHARED", exact: true })).toBeVisible();
    for (const id of ["empty-local", "empty-shared"]) {
      const line = left.getByTestId(id);
      await expect(line).toBeVisible();
      expect((await line.innerText()).trim().length).toBeGreaterThan(0);
    }
    await expect(left.getByRole("heading", { name: "Tags", exact: true })).toBeVisible();
    // LOCAL above SHARED above Tags.
    const ys = await left.getByRole("heading").evaluateAll((hs) => hs.map((h) => [h.textContent?.trim(), h.getBoundingClientRect().y] as const));
    const y = (name: string) => ys.find(([t]) => t === name)![1];
    expect(y("LOCAL")).toBeLessThan(y("SHARED"));
    expect(y("SHARED")).toBeLessThan(y("Tags"));
  });

  test("the viewing area shows the empty state 'No note open · Ctrl+N'", async ({ page }) => {
    await openShell(page);
    const view = page.locator('[data-col="view"]');
    await expect(view).toContainText("No note open · Ctrl+N");
    await expect(view.getByTestId("empty-view")).toBeVisible();
  });

  test("the right sidebar has Outline, Backlinks, Tags · Properties and AI notes, all collapsed", async ({ page }) => {
    await openShell(page);
    const right = page.locator('[data-col="right"]');
    const names = ["Outline", "Backlinks", "Tags · Properties", "AI notes"];
    const found = await right.getByTestId("section-header").evaluateAll((els) => els.map((e) => [e.textContent?.trim(), e.getAttribute("aria-expanded")] as const));
    expect(found).toEqual(names.map((n) => [n, "false"]));
    for (const n of names) await expect(right.getByRole("button", { name: n, exact: true })).toBeVisible();
  });

  test("the status bar is a footer strip with text", async ({ page }) => {
    await openShell(page);
    const bar = page.getByTestId("status-bar");
    await expect(bar).toBeVisible();
    expect((await bar.innerText()).trim().length).toBeGreaterThan(0);
    const b = await bar.boundingBox();
    expect(b!.y + b!.height).toBeGreaterThanOrEqual(900 - 1);
    expect(b!.width).toBeGreaterThan(1000);
  });

  test("the favicon is favicon.svg, the same file as the slate design; the title is Distill", async ({ page }) => {
    await openShell(page);
    await expect(page).toHaveTitle("Distill");
    const href = await page.locator('link[rel~="icon"]').first().getAttribute("href");
    expect(href).not.toBeNull();
    expect(href!.split("?")[0]).toMatch(/favicon\.svg$/);
    expect(await page.locator('link[rel~="icon"]').count()).toBe(1);
    const res = await page.request.get(new URL(href!, page.url()).href);
    expect(res.ok()).toBe(true);
    expect(Buffer.compare(await res.body(), readFileSync(designFile("white-on-slate", "favicon.svg")))).toBe(0);
  });

  test("no visible 'Collide' in the shell", async ({ page }) => {
    await openShell(page);
    await expect(page.locator("body")).not.toContainText(/Collide/i);
    await expect(page.getByText(/Collide/i)).toHaveCount(0);
    await expect(page.locator('[aria-label*="Collide" i], [title*="Collide" i], [alt*="Collide" i], [placeholder*="Collide" i]')).toHaveCount(0);
    expect(await page.title()).not.toMatch(/Collide/i);
  });

  test("the web entry (web.html) shows the same frame and reports platform web", async ({ page }) => {
    await openShell(page, "/web.html");
    const s = await state(page);
    expect(s.platform).toBe("web");
    expect(s.columns).toEqual({ left: "expanded", right: "expanded" });
    expect((await columns(page)).map((c) => c.col)).toEqual(["left", "view", "right"]);
    await expect(page.getByTestId("app-header")).toContainText("Distill");
    // CHANGED in T4 (Grant-approved 2026-12-13, ISSUES 13): the sync pill is in the tab strip right of the sidebar, not in a header.
    await expect(page.getByTestId("sync-pill")).toHaveText("No Netting host");
    expect((await page.getByTestId("sync-pill").boundingBox())!.x).toBeGreaterThanOrEqual(279);
    await expect(page.locator('[data-col="view"]')).toContainText("No note open · Ctrl+N");
  });
});

test.describe("T1 shell (phone 400 x 800)", () => {
  test.use({ viewport: { width: 400, height: 800 } });

  test("slate accent, the inline mark and no 'Collide'", async ({ page }) => {
    await openShell(page);
    const s = await state(page);
    expect([s.version, s.theme, s.aura, s.accent.toUpperCase()]).toEqual([1, "system", "sage", "#5C7474"]);
    await expect(page.locator("body")).not.toContainText(/Collide/i);
    await expect(page.locator('img[src*="distill-icon"], img[src*="distill-mark"]')).toHaveCount(0);
    const all = await page.locator('[data-testid="distill-mark"]').evaluateAll((els) => els.map((e) => [e.localName, e.getAttribute("fill")]));
    expect(all.length).toBeGreaterThanOrEqual(1);
    for (const [tag, fill] of all) expect([tag, fill]).toEqual(["svg", "currentColor"]);
    // The three columns still exist, in order.
    expect((await columns(page)).map((c) => c.col)).toEqual(["left", "view", "right"]);
  });
});
