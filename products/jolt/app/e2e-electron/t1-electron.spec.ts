// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./launch";

// T1 acceptance (Lydia, written before the app): the Electron shell is Jolt (`xvfb-run -a pnpm e2e:electron`).
//
// What the app must provide:
//   - document title "Jolt" and BrowserWindow title "Jolt" (one window); app.getName() "Jolt" (productName);
//   - the default user-data folder is named "Jolt" (nothing overrides it);
//   - a Tray with tooltip "Jolt" and the flame icon from electron/icons/;
//   - the window icon electron/icons/icon.png (icon.ico allowed on Windows);
//   - JOLT_E2E=1 -> globalThis.__joltMain = { tray, trayToolTip, trayIcon, windowIcon } in the main process, and
//     only then (never set in a packaged app, never without the variable);
//   - the preload bridge window.jolt (an object) and the test hook window.__jolt.state() in the window.

const appDir = fileURLToPath(new URL("..", import.meta.url));
const iconsDir = join(appDir, "electron", "icons");
const flame = (name: string) => fileURLToPath(new URL(`../../../../design/app-icons/Jolt/white-on-flame/${name}`, import.meta.url));
const same = (a: string, b: string) => Buffer.compare(readFileSync(a), readFileSync(b)) === 0;
/** The design file an icon in electron/icons/ must equal. */
const designFor = (icon: string) => flame(icon.endsWith(".ico") ? "favicon.ico" : "favicon-512.png");

type MainHook = { tray?: unknown; trayToolTip?: unknown; trayIcon?: unknown; windowIcon?: unknown };
type Win = { __jolt?: { state?: unknown }; jolt?: unknown };

test("the window is titled Jolt and the app is named Jolt", async () => {
  const { app, close } = await launch();
  try {
    const page = await app.firstWindow();
    await expect(page).toHaveTitle("Jolt");
    await page.waitForFunction(() => typeof (window as unknown as Win).__jolt?.state === "function");
    expect(page.url()).not.toMatch(/^collide:/);
    const bridge = await page.evaluate(() => ({
      jolt: typeof (window as unknown as Win).jolt,
      collide: typeof (window as unknown as { collide?: unknown }).collide,
    }));
    expect(bridge).toEqual({ jolt: "object", collide: "undefined" });
    const main = await app.evaluate(({ app: a, BrowserWindow }) => ({
      name: a.getName(),
      windows: BrowserWindow.getAllWindows().map((w) => w.getTitle()),
    }));
    expect(main.name).toBe("Jolt");
    expect(main.windows).toEqual(["Jolt"]);
  } finally {
    await close();
  }
});

test("the default user-data folder is named Jolt", async () => {
  const { app, configHome, close } = await launch({ defaultUserData: true });
  try {
    const userData = await app.evaluate(({ app: a }) => a.getPath("userData"));
    expect(resolve(userData)).toBe(resolve(join(configHome, "Jolt")));
    expect(existsSync(userData)).toBe(true);
  } finally {
    await close();
  }
});

test("a tray icon with the tooltip Jolt and the flame icon", async () => {
  const { app, close } = await launch();
  try {
    const tray = await app.evaluate(({ Tray }) => {
      const hook = (globalThis as unknown as { __joltMain?: MainHook }).__joltMain;
      const t = hook?.tray as InstanceType<typeof Tray> | undefined;
      return {
        hook: hook !== undefined,
        isTray: t instanceof Tray,
        alive: t instanceof Tray ? !t.isDestroyed() : false,
        toolTip: hook?.trayToolTip,
        icon: hook?.trayIcon,
      };
    });
    expect(tray.hook, "globalThis.__joltMain with JOLT_E2E=1").toBe(true);
    expect(tray.isTray).toBe(true);
    expect(tray.alive).toBe(true);
    expect(tray.toolTip).toBe("Jolt");
    expect(typeof tray.icon).toBe("string");
    const icon = resolve(tray.icon as string);
    expect([join(iconsDir, "icon.png"), join(iconsDir, "icon.ico")]).toContain(icon);
    expect(same(icon, designFor(icon))).toBe(true);
  } finally {
    await close();
  }
});

test("the window icon is electron/icons/icon.png (icon.ico on Windows)", async () => {
  const { app, close } = await launch();
  try {
    const windowIcon = await app.evaluate(() => (globalThis as unknown as { __joltMain?: MainHook }).__joltMain?.windowIcon);
    expect(typeof windowIcon).toBe("string");
    const icon = resolve(windowIcon as string);
    const allowed = process.platform === "win32" ? [join(iconsDir, "icon.png"), join(iconsDir, "icon.ico")] : [join(iconsDir, "icon.png")];
    expect(allowed).toContain(icon);
    expect(same(icon, designFor(icon))).toBe(true);
  } finally {
    await close();
  }
});

test("without JOLT_E2E=1 the main-process hook does not exist", async () => {
  const { app, close } = await launch({ e2e: false });
  try {
    const page = await app.firstWindow();
    await expect(page).toHaveTitle("Jolt");
    const hook = await app.evaluate(() => typeof (globalThis as unknown as { __joltMain?: unknown }).__joltMain);
    expect(hook).toBe("undefined");
  } finally {
    await close();
  }
});
