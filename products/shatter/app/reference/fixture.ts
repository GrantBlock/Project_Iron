import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

// The shared fixture of the Shatter reference specs (T1, written by Lydia before the app exists).
//
// A spec is written once and runs against the design screens (project "screens") and against the app (project "app").
// It may use only:
//   - the visible UI: roles, labels and text (page.getByRole, getByLabel, getByText);
//   - `state()`: window.__shatter.state(), the read-only test hook (reference/HOOK.md);
//   - `marks()`: the inline Shatter marks (the one thing without a role; how each target marks it lives here).
// What differs between the two targets belongs in this file, not in a spec.
//
// What the APP must provide for these specs:
//   - window.__shatter.state() (reference/HOOK.md), defined once the shell is ready;
//   - every inline Shatter mark is an <svg data-testid="shatter-mark"> (the ShatterMark component in src/ds/);
//   - the buttons and landmarks the specs name (see each spec's header comment).
//
// The screens: ../../design/screens/*.dc.html, served unchanged over a routed origin (no server, nothing written);
// their request for ./support.js is answered with reference/screens-support.js. Other hosts (web fonts) are aborted.

export const SCREENS_ORIGIN = "http://shatter-screens.test";
/** The app as built by `vite build`, served by `vite preview`. */
export const APP_PORT = 4173;
/** The size of the design screens (canvas.json boards, data-props $preview). */
export const VIEWPORT = { width: 1440, height: 900 } as const;

export type Target = "screens" | "app";
export interface RefOptions {
  target: Target;
  /** The app's address (project "app"); unused for the screens. */
  targetUrl: string;
}

/** The part of window.__shatter.state() both targets give (reference/HOOK.md). */
export interface RefState {
  version: 1;
  view: string;
  sidebar: { left: boolean; right: boolean };
  [field: string]: unknown;
}

/** The design screens a spec can start from: "Main" is screen 1 (Live view), "Focus" is screen 1c (Panels collapsed). */
export type Screen = "Main" | "Focus";

const here = fileURLToPath(new URL(".", import.meta.url));
const screensDir = fileURLToPath(new URL("../../design/screens/", import.meta.url));
const shimFile = join(here, "screens-support.js");

/** The path data of design/icons/shatter-mark.svg: the mark is never redrawn. */
export const MARK_PATH = (() => {
  const svg = readFileSync(fileURLToPath(new URL("../../design/icons/shatter-mark.svg", import.meta.url)), "utf8");
  const d = /\sd="([^"]+)"/.exec(svg);
  if (!d) throw new Error("design/icons/shatter-mark.svg has no path data");
  return d[1];
})();

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".css": "text/css" };

async function routeScreens(page: Page) {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== SCREENS_ORIGIN) return route.abort();
    const name = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (name === "support.js") return route.fulfill({ status: 200, contentType: TYPES[".js"], body: readFileSync(shimFile) });
    const file = normalize(join(screensDir, name));
    if (!file.startsWith(screensDir.endsWith(sep) ? screensDir : screensDir + sep)) return route.fulfill({ status: 403, body: "" });
    try {
      return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
    } catch {
      return route.fulfill({ status: 404, body: "" });
    }
  });
}

type Hooked = { __shatter?: { state?: () => RefState } };
const ready = (page: Page) => page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");

interface Fixtures {
  /**
   * Load the target fresh at the given screen's starting point and wait until the hook is there.
   * Screens: that .dc.html file. App: the app; for "Focus" both side panels are then hidden with their buttons
   * (the app has one start state; screen 1c is that state with the panels collapsed).
   */
  open: (screen?: Screen) => Promise<void>;
  /** window.__shatter.state(): a fresh copy each call. */
  state: () => Promise<RefState>;
  /** Every inline Shatter mark on the page (visible or not). */
  marks: () => Locator;
  /** Uncaught page errors so far; checked after every test (a spec fails if there are any). */
  pageErrors: string[];
}

export const test = base.extend<Fixtures & RefOptions>({
  target: ["screens", { option: true }],
  targetUrl: ["", { option: true }],

  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await use(errors);
      expect(errors, "uncaught errors in the page").toEqual([]);
    },
    { auto: true },
  ],

  state: async ({ page }, use) => {
    await use(() => page.evaluate(() => (window as unknown as Hooked).__shatter!.state!()));
  },

  open: async ({ page, target, targetUrl }, use) => {
    await use(async (screen: Screen = "Main") => {
      await page.setViewportSize(VIEWPORT);
      if (target === "screens") {
        await routeScreens(page);
        await page.goto(`${SCREENS_ORIGIN}/${screen}.dc.html`);
        await ready(page);
        return;
      }
      await page.goto(targetUrl);
      await ready(page);
      if (screen === "Focus") {
        const s = await page.evaluate(() => (window as unknown as Hooked).__shatter!.state!());
        if (s.sidebar.left) await page.getByRole("button", { name: "Show or hide left panel", exact: true }).click();
        if (s.sidebar.right) await page.getByRole("button", { name: "Show or hide clipboard", exact: true }).click();
      }
    });
  },

  marks: async ({ page, target }, use) => {
    await use(() => (target === "screens" ? page.locator('svg[viewBox="0 0 64 64"]:has(> path[fill="currentColor"])') : page.locator('[data-testid="shatter-mark"]')));
  },
});

export { expect };
