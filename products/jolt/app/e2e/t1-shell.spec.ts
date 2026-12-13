// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// T1 acceptance (Lydia, written before the app): the Jolt shell in the browser build (`pnpm e2e`,
// playwright.config.ts as Collide's: Vite dev server, baseURL http://localhost:1420, chromium).
//
// What the app must provide:
//   - window.__jolt.state() (reference/HOOK.md, version 1): a fresh plain object on every call with
//     { version: 1, theme, aura, accent, columns: { open, clipboard } ("expanded" | "collapsed"),
//       tabs: [{ id, title, path }], activeTab }; defaults theme "aura", aura "lichen", accent "#E25822",
//     one tab titled "Shared", both columns "expanded".
//   - the inline JoltMark: <svg data-testid="jolt-mark" fill="currentColor" viewBox="0 0 128 128"> with exactly the
//     path data of design/app-icons/Jolt/black-on-transparent/jolt-icon-512.svg (src/ds/JoltMark.tsx), visible in
//     the title bar. No <img> of the mark or of the coloured icon inside the app.
//   - title bar: an element with data-testid="titlebar" holding the mark, the text "Jolt", exactly one folder tab
//     (data-testid="folder-tab", role="tab", text "Shared") and the + button (data-testid="new-tab", aria-label "New tab").
//   - columns: exactly four elements with data-col="open" | "sidebar" | "files" | "clipboard", in that order,
//     left to right. Widths: sidebar 260 px, clipboard 270 px; a collapsed Open or Clipboard is a 44 px strip.
//   - collapse buttons: data-testid="collapse-open" and data-testid="collapse-clipboard" (one button each, toggling;
//     aria-expanded "true" while expanded). They sit in the column they collapse.
//   - THEME SWITCH used here: localStorage "jolt.theme" is one of "system" | "light" | "dark" | "aura" and "jolt.aura"
//     one of the Aura grounds; the shell reads them on start. Settings -> Appearance (a button named "Appearance"
//     opening a dialog named "Appearance" with theme buttons "Light", "Dark", "Aura", as Collide's) writes the same keys.
//   - index.html: <title>Jolt</title> and a favicon link to favicon.svg (served from electron/icons/).
//   - no visible text, aria-label or title containing "Collide" in the shell as it opens.

const designFile = (...p: string[]) => fileURLToPath(new URL(`../../../../design/app-icons/Jolt/${p.join("/")}`, import.meta.url));
const MARK_PATHS = [...readFileSync(designFile("black-on-transparent", "jolt-icon-512.svg"), "utf8").matchAll(/<path\b[^>]*?\sd="([^"]+)"/g)].map((m) => m[1]);

type State = {
  version: number;
  theme: string;
  aura: string;
  accent: string;
  columns: { open: string; clipboard: string };
  tabs: { id: unknown; title: string; path: string }[];
  activeTab: unknown;
};
type Hooked = { __jolt?: { state?: () => State } };

async function openShell(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__jolt?.state === "function");
}
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__jolt!.state!());

/** Theme through the documented pref, set before the app's scripts run. */
async function useTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((t) => {
    localStorage.setItem("jolt.theme", t);
  }, theme);
}

/** Every visible mark in the title bar, with its colours. */
async function titleMarks(page: Page) {
  const marks = page.locator('[data-testid="titlebar"] [data-testid="jolt-mark"]');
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

/** The four columns, left to right as laid out, with their DOM order and width. */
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

  test("the default theme is Aura Lichen with the flame accent #E25822", async ({ page }) => {
    await openShell(page);
    const s = await state(page);
    expect(s.theme).toBe("aura");
    expect(s.aura).toBe("lichen");
    expect(s.accent.toUpperCase()).toBe("#E25822");
  });

  test("__jolt.state() is version 1 with the T1 fields, a fresh plain object each call", async ({ page }) => {
    await openShell(page);
    const s = await state(page);
    expect(s.version).toBe(1);
    for (const k of ["version", "theme", "aura", "accent", "columns", "tabs", "activeTab"]) expect(s).toHaveProperty(k);
    expect(s.columns).toEqual({ open: "expanded", clipboard: "expanded" });
    expect(s.tabs).toHaveLength(1);
    expect(s.tabs[0]).toMatchObject({ title: "Shared" });
    expect(typeof s.tabs[0].path).toBe("string");
    expect(s.tabs[0]).toHaveProperty("id");

    const fresh = await page.evaluate(() => {
      const hook = (window as unknown as Hooked).__jolt!;
      const a = hook.state!();
      const b = hook.state!();
      const plain = Object.getPrototypeOf(a) === Object.prototype && JSON.stringify(a) === JSON.stringify(JSON.parse(JSON.stringify(a)));
      const distinct = a !== b && a.columns !== b.columns && a.tabs !== b.tabs;
      // Changing a copy never changes the app.
      a.columns.open = "changed";
      a.tabs.push({ id: "x", title: "changed", path: "" });
      a.theme = "changed";
      const c = hook.state!();
      return { plain, distinct, untouched: c.columns.open === "expanded" && c.tabs.length === 1 && c.theme === "aura" };
    });
    expect(fresh).toEqual({ plain: true, distinct: true, untouched: true });
  });

  test("the mark is an inline currentColor <svg> with the design's path data, never an <img>", async ({ page }) => {
    await openShell(page);
    const marks = await titleMarks(page);
    expect(marks.length, "a visible Jolt mark in the title bar").toBeGreaterThanOrEqual(1);
    expect(MARK_PATHS.length).toBeGreaterThanOrEqual(1);
    for (const m of marks) {
      expect(m.tag).toBe("svg");
      expect(m.fillAttr).toBe("currentColor");
      expect(m.viewBox).toBe("0 0 128 128");
      expect(m.d).toEqual(MARK_PATHS);
      // Paths take the svg's colour (no fixed black from the design file).
      for (const f of m.pathFills) expect(f).toBe(m.color);
    }
    const all = await page.locator('[data-testid="jolt-mark"]').evaluateAll((els) => els.map((e) => [e.localName, e.getAttribute("fill")]));
    expect(all.length).toBeGreaterThanOrEqual(1);
    for (const [tag, fill] of all) expect([tag, fill]).toEqual(["svg", "currentColor"]);
    // No picture of the mark, and the coloured icon is for outside the app only.
    await expect(page.locator('img[src*="jolt-icon"], img[src*="jolt-mark"]')).toHaveCount(0);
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
        const marks = await titleMarks(page);
        expect(marks.length, `a visible title bar mark in ${theme}`).toBeGreaterThanOrEqual(1);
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

  test("Settings -> Appearance switches to Dark and the mark follows", async ({ page }) => {
    await openShell(page);
    await page.getByRole("button", { name: "Appearance", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Appearance" });
    await dialog.getByRole("button", { name: "Dark", exact: true }).click();
    await expect.poll(async () => (await state(page)).theme).toBe("dark");
    const marks = await titleMarks(page);
    expect(marks.length).toBeGreaterThanOrEqual(1);
    for (const m of marks) expect(m.color).toBe(m.parent);
  });

  test("columns run open, sidebar, files, clipboard, left to right", async ({ page }) => {
    await openShell(page);
    const cols = await columns(page);
    expect(cols.map((c) => c.col)).toEqual(["open", "sidebar", "files", "clipboard"]);
    for (let i = 1; i < cols.length; i++) expect(cols[i].x, `${cols[i].col} is right of ${cols[i - 1].col}`).toBeGreaterThanOrEqual(cols[i - 1].x + cols[i - 1].width - 1);
    for (const c of cols) {
      expect(c.width, `${c.col} has width`).toBeGreaterThan(0);
      expect(c.height, `${c.col} has height`).toBeGreaterThan(100);
    }
  });

  test("sidebar is 260 px, clipboard 270 px", async ({ page }) => {
    await openShell(page);
    expect(await widthOf(page, "sidebar")).toBeCloseTo(260, 0);
    expect(await widthOf(page, "clipboard")).toBeCloseTo(270, 0);
    // Open and files share what is left.
    expect(await widthOf(page, "open")).toBeGreaterThan(44);
    expect(await widthOf(page, "files")).toBeGreaterThan(0);
  });

  test("Open and Clipboard collapse to 44 px strips and expand again; state().columns follows", async ({ page }) => {
    await openShell(page);
    const openBtn = page.getByTestId("collapse-open");
    const clipBtn = page.getByTestId("collapse-clipboard");
    await expect(openBtn).toHaveAttribute("aria-expanded", "true");
    await expect(clipBtn).toHaveAttribute("aria-expanded", "true");

    await openBtn.click();
    await expect.poll(async () => (await state(page)).columns).toEqual({ open: "collapsed", clipboard: "expanded" });
    await expect(openBtn).toHaveAttribute("aria-expanded", "false");
    await expect.poll(() => widthOf(page, "open")).toBeCloseTo(44, 0);
    expect(await widthOf(page, "clipboard")).toBeCloseTo(270, 0);
    expect(await widthOf(page, "sidebar")).toBeCloseTo(260, 0);

    await clipBtn.click();
    await expect.poll(async () => (await state(page)).columns).toEqual({ open: "collapsed", clipboard: "collapsed" });
    await expect(clipBtn).toHaveAttribute("aria-expanded", "false");
    await expect.poll(() => widthOf(page, "clipboard")).toBeCloseTo(44, 0);
    expect(await widthOf(page, "open")).toBeCloseTo(44, 0);
    // The files column takes the room; the order is unchanged.
    expect((await columns(page)).map((c) => c.col)).toEqual(["open", "sidebar", "files", "clipboard"]);
    expect(await widthOf(page, "files")).toBeGreaterThan(530);

    await openBtn.click();
    await expect.poll(async () => (await state(page)).columns).toEqual({ open: "expanded", clipboard: "collapsed" });
    await expect.poll(() => widthOf(page, "open")).toBeGreaterThan(44);
    await clipBtn.click();
    await expect.poll(async () => (await state(page)).columns).toEqual({ open: "expanded", clipboard: "expanded" });
    await expect.poll(() => widthOf(page, "clipboard")).toBeCloseTo(270, 0);
  });

  test("the title bar shows the mark, the name Jolt, one folder tab and a + button", async ({ page }) => {
    await openShell(page);
    const bar = page.getByTestId("titlebar");
    await expect(bar).toBeVisible();
    await expect(bar.getByTestId("jolt-mark")).toBeVisible();
    await expect(bar).toContainText("Jolt");
    await expect(bar.getByTestId("folder-tab")).toHaveCount(1);
    await expect(bar.getByRole("tab")).toHaveCount(1);
    await expect(bar.getByTestId("folder-tab")).toContainText("Shared");
    await expect(bar.getByTestId("new-tab")).toBeVisible();
    await expect(bar.getByRole("button", { name: "New tab" })).toBeVisible();
    // The title bar is the top strip of the window.
    const b = await bar.boundingBox();
    expect(b!.y).toBeLessThanOrEqual(1);
    expect(b!.width).toBeGreaterThan(1000);
  });

  test("the favicon is favicon.svg, the same file as the flame design; the title is Jolt", async ({ page }) => {
    await openShell(page);
    await expect(page).toHaveTitle("Jolt");
    const href = await page.locator('link[rel~="icon"]').first().getAttribute("href");
    expect(href).not.toBeNull();
    expect(href!.split("?")[0]).toMatch(/favicon\.svg$/);
    expect(await page.locator('link[rel~="icon"]').count()).toBe(1);
    const res = await page.request.get(new URL(href!, page.url()).href);
    expect(res.ok()).toBe(true);
    expect(Buffer.compare(await res.body(), readFileSync(designFile("white-on-flame", "favicon.svg")))).toBe(0);
  });

  test("no visible 'Collide' in the shell", async ({ page }) => {
    await openShell(page);
    await expect(page.locator("body")).not.toContainText(/Collide/i);
    await expect(page.getByText(/Collide/i)).toHaveCount(0);
    await expect(page.locator('[aria-label*="Collide" i], [title*="Collide" i], [alt*="Collide" i], [placeholder*="Collide" i]')).toHaveCount(0);
    expect(await page.title()).not.toMatch(/Collide/i);
  });
});

test.describe("T1 shell (phone 400 x 800)", () => {
  test.use({ viewport: { width: 400, height: 800 } });

  test("Aura Lichen, flame accent, the inline mark and no 'Collide'", async ({ page }) => {
    await openShell(page);
    const s = await state(page);
    expect([s.version, s.theme, s.aura, s.accent.toUpperCase()]).toEqual([1, "aura", "lichen", "#E25822"]);
    await expect(page.locator("body")).not.toContainText(/Collide/i);
    await expect(page.locator('img[src*="jolt-icon"], img[src*="jolt-mark"]')).toHaveCount(0);
    const all = await page.locator('[data-testid="jolt-mark"]').evaluateAll((els) => els.map((e) => [e.localName, e.getAttribute("fill")]));
    expect(all.length).toBeGreaterThanOrEqual(1);
    for (const [tag, fill] of all) expect([tag, fill]).toEqual(["svg", "currentColor"]);
    // Four columns still exist, in order.
    expect((await columns(page)).map((c) => c.col)).toEqual(["open", "sidebar", "files", "clipboard"]);
  });
});
