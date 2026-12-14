// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./launch";

// T1 acceptance (Lydia, written before the app): the Electron shell is Distill (`xvfb-run -a pnpm e2e:electron`).
// Exact names are in test/CONTRACT-TESTS.md.
//
// What the app must provide:
//   - document title "Distill" and BrowserWindow title "Distill" (one window); app.getName() "Distill" (productName);
//   - the default user-data folder is named "Distill" (nothing overrides it);
//   - the window icon electron/icons/icon.png (icon.ico allowed on Windows), a byte copy of the slate design icon;
//   - DISTILL_E2E=1 (and not packaged) -> globalThis.__distillMain = { windowIcon } in the main process, and only
//     then (never in a packaged app, never without the variable);
//   - the preload bridge window.distill (an object), no window.collide, and window.__distill.state() with
//     platform "desktop" and the T1 fields.

const appDir = fileURLToPath(new URL("..", import.meta.url));
const iconsDir = join(appDir, "electron", "icons");
const slate = (name: string) => fileURLToPath(new URL(`../../../../design/app-icons/Distill/white-on-slate/${name}`, import.meta.url));
const same = (a: string, b: string) => Buffer.compare(readFileSync(a), readFileSync(b)) === 0;
/** The design file an icon in electron/icons/ must equal. */
const designFor = (icon: string) => slate(icon.endsWith(".ico") ? "favicon.ico" : "favicon-512.png");

type MainHook = { windowIcon?: unknown };
type Win = { __distill?: { state?: () => { platform: string; version: number; syncState: string; accent: string; columns: unknown; tabs: unknown[]; activeTab: unknown } }; distill?: unknown };

test("the window is titled Distill and the app is named Distill", async () => {
  const { app, close } = await launch();
  try {
    const page = await app.firstWindow();
    await expect(page).toHaveTitle("Distill");
    await page.waitForFunction(() => typeof (window as unknown as Win).__distill?.state === "function");
    expect(page.url()).not.toMatch(/^collide:/);
    const bridge = await page.evaluate(() => ({
      distill: typeof (window as unknown as Win).distill,
      collide: typeof (window as unknown as { collide?: unknown }).collide,
    }));
    expect(bridge).toEqual({ distill: "object", collide: "undefined" });
    const main = await app.evaluate(({ app: a, BrowserWindow }) => ({
      name: a.getName(),
      windows: BrowserWindow.getAllWindows().map((w) => w.getTitle()),
    }));
    expect(main.name).toBe("Distill");
    expect(main.windows).toEqual(["Distill"]);
  } finally {
    await close();
  }
});

test("inside Electron the hook reports platform desktop and the T1 state", async () => {
  const { app, close } = await launch();
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Win).__distill?.state === "function");
    const s = await page.evaluate(() => (window as unknown as Win).__distill!.state!());
    expect(s.platform).toBe("desktop");
    expect(s.version).toBe(1);
    expect(s.accent.toUpperCase()).toBe("#5C7474");
    expect(s.columns).toEqual({ left: "expanded", right: "expanded" });
    expect(s.tabs).toEqual([]);
    expect(s.activeTab).toBeNull();
    expect(s.syncState).toBe("no-host");
    await expect(page.getByTestId("app-header")).toContainText("Distill");
    await expect(page.getByTestId("distill-mark")).toBeVisible();
  } finally {
    await close();
  }
});

test("the default user-data folder is named Distill", async () => {
  const { app, configHome, close } = await launch({ defaultUserData: true });
  try {
    const userData = await app.evaluate(({ app: a }) => a.getPath("userData"));
    expect(resolve(userData)).toBe(resolve(join(configHome, "Distill")));
    expect(existsSync(userData)).toBe(true);
  } finally {
    await close();
  }
});

test("the window icon is electron/icons/icon.png (icon.ico on Windows), a copy of the slate icon", async () => {
  const { app, close } = await launch();
  try {
    const windowIcon = await app.evaluate(() => (globalThis as unknown as { __distillMain?: MainHook }).__distillMain?.windowIcon);
    expect(typeof windowIcon, "globalThis.__distillMain.windowIcon with DISTILL_E2E=1").toBe("string");
    const icon = resolve(windowIcon as string);
    const allowed = process.platform === "win32" ? [join(iconsDir, "icon.png"), join(iconsDir, "icon.ico")] : [join(iconsDir, "icon.png")];
    expect(allowed).toContain(icon);
    expect(same(icon, designFor(icon))).toBe(true);
  } finally {
    await close();
  }
});

test("with DISTILL_E2E=1 and not packaged, the main-process hook exists and has only windowIcon and sync", async () => {
  const { app, close } = await launch();
  try {
    const hook = await app.evaluate(({ app: a }) => ({
      packaged: a.isPackaged,
      keys: Object.keys((globalThis as unknown as { __distillMain?: object }).__distillMain ?? {}).sort(),
    }));
    expect(hook.packaged).toBe(false);
    expect(hook.keys).toEqual(["sync", "windowIcon"]);
  } finally {
    await close();
  }
});

test("without DISTILL_E2E=1 the main-process hook does not exist", async () => {
  const { app, close } = await launch({ e2e: false });
  try {
    const page = await app.firstWindow();
    await expect(page).toHaveTitle("Distill");
    const hook = await app.evaluate(() => typeof (globalThis as unknown as { __distillMain?: unknown }).__distillMain);
    expect(hook).toBe("undefined");
  } finally {
    await close();
  }
});
