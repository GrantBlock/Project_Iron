import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// T1 acceptance (Lydia, written before the app): the Shatter shell in the browser build (`pnpm e2e`,
// playwright.config.ts as Collide's: Vite dev server, baseURL http://localhost:1420, chromium).
//
// What the app must provide:
//   - window.__shatter.state() (reference/HOOK.md, version 1): a fresh plain object on every call with
//     { version: 1, view: string, tabs: array, theme, aura, sidebar: { left: boolean, right: boolean },
//       mode: "host" | "connected", port: number }; defaults theme "aura", aura "lichen", mode "host", port 3600.
//   - every inline Shatter mark is <svg data-testid="shatter-mark" fill="currentColor" viewBox="0 0 64 64"> with
//     exactly the path data of design/icons/shatter-mark.svg (the ShatterMark component in src/ds/); one is visible
//     in the header strip (top 60 px). No <img> of the mark or of the coloured icon inside the app.
//   - THEME SWITCH used here (a documented pref, Collide's prefs.ts renamed): localStorage "shatter.theme" is one of
//     "system" | "light" | "dark" | "aura" and "shatter.aura" one of the Aura grounds; the shell reads them on start.
//     Settings → Appearance writes the same keys.
//   - index.html: <title>Shatter</title> and <link rel="icon" href=…favicon.svg> serving electron/icons/favicon.svg
//     (byte-identical to design/icons/favicon.svg).
//   - no visible text, aria-label or title containing "Collide" in the shell as it opens.

const designIcon = (name: string) => fileURLToPath(new URL(`../../design/icons/${name}`, import.meta.url));
const MARK_PATH = (() => {
  const d = /\sd="([^"]+)"/.exec(readFileSync(designIcon("shatter-mark.svg"), "utf8"));
  if (!d) throw new Error("design/icons/shatter-mark.svg has no path data");
  return d[1];
})();
const HEADER_PX = 60;

type Hooked = { __shatter?: { state?: () => Record<string, unknown> } };

async function openShell(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
}
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__shatter!.state!());

/** Theme through the documented pref, set before the app's scripts run. */
async function useTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((t) => {
    localStorage.setItem("shatter.theme", t);
  }, theme);
}

/** Every visible mark in the header strip, with its colours. */
async function headerMarks(page: Page) {
  const marks = page.locator('[data-testid="shatter-mark"]');
  const n = await marks.count();
  const out: { tag: string; fillAttr: string | null; viewBox: string | null; d: (string | null)[]; color: string; fill: string; parent: string }[] = [];
  for (let i = 0; i < n; i++) {
    const m = marks.nth(i);
    if (!(await m.isVisible())) continue;
    const b = await m.boundingBox();
    if (!b || b.width === 0 || b.height === 0 || b.y + b.height > HEADER_PX) continue;
    out.push(
      await m.evaluate((svg) => ({
        tag: svg.localName,
        fillAttr: svg.getAttribute("fill"),
        viewBox: svg.getAttribute("viewBox"),
        d: Array.from(svg.querySelectorAll("path")).map((p) => p.getAttribute("d")),
        color: getComputedStyle(svg).color,
        fill: getComputedStyle(svg).fill,
        parent: getComputedStyle(svg.parentElement!).color,
      })),
    );
  }
  return out;
}

test.describe("T1 shell (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the default theme is Aura Lichen", async ({ page }) => {
    await openShell(page);
    const s = await state(page);
    expect(s.theme).toBe("aura");
    expect(s.aura).toBe("lichen");
  });

  test("__shatter.state() is version 1 with the T1 fields, a fresh plain object each call", async ({ page }) => {
    await openShell(page);
    const s = await state(page);
    expect(s.version).toBe(1);
    expect(typeof s.view).toBe("string");
    expect(Array.isArray(s.tabs)).toBe(true);
    expect(s.sidebar).toEqual({ left: expect.any(Boolean), right: expect.any(Boolean) });
    expect(["host", "connected"]).toContain(s.mode);
    expect(s.mode).toBe("host");
    expect(s.port).toBe(3600);
    for (const k of ["version", "view", "tabs", "theme", "aura", "sidebar", "mode", "port"]) expect(s).toHaveProperty(k);

    const fresh = await page.evaluate(() => {
      const hook = (window as unknown as Hooked).__shatter!;
      const a = hook.state!() as { sidebar: { left: unknown }; tabs: unknown[]; port: unknown };
      const b = hook.state!() as { sidebar: unknown; tabs: unknown[] };
      const plain = Object.getPrototypeOf(a) === Object.prototype && JSON.stringify(a) === JSON.stringify(JSON.parse(JSON.stringify(a)));
      const distinct = a !== b && a.sidebar !== b.sidebar && a.tabs !== b.tabs;
      // Changing a copy never changes the app.
      a.sidebar.left = "changed";
      a.tabs.push("changed");
      a.port = 1;
      const c = hook.state!() as { sidebar: { left: unknown }; tabs: unknown[]; port: unknown };
      return { plain, distinct, untouched: c.sidebar.left !== "changed" && !c.tabs.includes("changed") && c.port === 3600 };
    });
    expect(fresh).toEqual({ plain: true, distinct: true, untouched: true });
  });

  test("the mark is an inline currentColor <svg>, never an <img>", async ({ page }) => {
    await openShell(page);
    const marks = await headerMarks(page);
    expect(marks.length, "a visible Shatter mark in the header").toBeGreaterThanOrEqual(1);
    for (const m of marks) {
      expect(m.tag).toBe("svg");
      expect(m.fillAttr).toBe("currentColor");
      expect(m.viewBox).toBe("0 0 64 64");
      expect(m.d).toEqual([MARK_PATH]);
    }
    // Every mark in the page (visible or not) is the same inline svg.
    const all = await page.locator('[data-testid="shatter-mark"]').evaluateAll((els) => els.map((e) => [e.localName, e.getAttribute("fill")]));
    expect(all.length).toBeGreaterThanOrEqual(1);
    for (const [tag, fill] of all) expect([tag, fill]).toEqual(["svg", "currentColor"]);
    // No picture of the mark, and the coloured icon is for outside the app only.
    await expect(page.locator('img[src*="shatter-mark"]')).toHaveCount(0);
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

  test("the favicon is favicon.svg, the same file as design/icons/favicon.svg; the title is Shatter", async ({ page }) => {
    await openShell(page);
    await expect(page).toHaveTitle("Shatter");
    const href = await page.locator('link[rel~="icon"]').first().getAttribute("href");
    expect(href).not.toBeNull();
    expect(href!.split("?")[0]).toMatch(/favicon\.svg$/);
    expect(await page.locator('link[rel~="icon"]').count()).toBe(1);
    const res = await page.request.get(new URL(href!, page.url()).href);
    expect(res.ok()).toBe(true);
    expect(Buffer.compare(await res.body(), readFileSync(designIcon("favicon.svg")))).toBe(0);
  });

  test("the default host port is 3600", async ({ page }) => {
    await openShell(page);
    expect((await state(page)).port).toBe(3600);
  });

  test("no visible 'Collide' in the shell", async ({ page }) => {
    await openShell(page);
    await expect(page.locator("body")).not.toContainText(/Collide/i);
    await expect(page.getByText(/Collide/i)).toHaveCount(0);
    await expect(page.locator('[aria-label*="Collide" i], [title*="Collide" i], [alt*="Collide" i], [placeholder*="Collide" i]')).toHaveCount(0);
    expect(await page.title()).not.toMatch(/Collide/i);
  });
});

test.describe("T1 shell (phone 400 × 800)", () => {
  test.use({ viewport: { width: 400, height: 800 } });

  test("Aura Lichen, port 3600, no 'Collide' and no <img> of the mark", async ({ page }) => {
    await openShell(page);
    const s = await state(page);
    expect([s.version, s.theme, s.aura, s.port]).toEqual([1, "aura", "lichen", 3600]);
    await expect(page.locator("body")).not.toContainText(/Collide/i);
    await expect(page.locator('img[src*="shatter-mark"]')).toHaveCount(0);
    const all = await page.locator('[data-testid="shatter-mark"]').evaluateAll((els) => els.map((e) => [e.localName, e.getAttribute("fill")]));
    expect(all.length).toBeGreaterThanOrEqual(1);
    for (const [tag, fill] of all) expect([tag, fill]).toEqual(["svg", "currentColor"]);
  });
});
