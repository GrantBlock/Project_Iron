import { expect, test } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./launch";

// T1 acceptance (Lydia, written before the app): the Electron shell is Shatter (`xvfb-run -a pnpm e2e:electron`).
//
// What the app must provide:
//   - document title "Shatter" and BrowserWindow title "Shatter"; app.getName() "Shatter" (productName);
//   - the default user-data folder is named "Shatter" (%APPDATA%/Shatter on Windows; nothing overrides it);
//   - a Tray with tooltip "Shatter" and the coloured icon from electron/icons/;
//   - the window icon electron/icons/icon.png (icon.ico allowed on Windows);
//   - SHATTER_E2E=1 → globalThis.__shatterMain = { tray, trayToolTip, trayIcon, windowIcon } in the main process
//     (see launch.ts and reference/HOOK.md);
//   - the shell's test hook window.__shatter.state() in the window.

const appDir = fileURLToPath(new URL("..", import.meta.url));
const iconsDir = join(appDir, "electron", "icons");
const designIcon = (name: string) => fileURLToPath(new URL(`../../design/icons/${name}`, import.meta.url));
const same = (a: string, b: string) => Buffer.compare(readFileSync(a), readFileSync(b)) === 0;

type MainHook = { tray?: unknown; trayToolTip?: unknown; trayIcon?: unknown; windowIcon?: unknown };

test("the window is titled Shatter and the app is named Shatter", async () => {
  const { app, close } = await launch();
  try {
    const page = await app.firstWindow();
    await expect(page).toHaveTitle("Shatter");
    await page.waitForFunction(() => typeof (window as unknown as { __shatter?: { state?: unknown } }).__shatter?.state === "function");
    expect(page.url()).not.toMatch(/^collide:/);
    const main = await app.evaluate(({ app: a, BrowserWindow }) => ({
      name: a.getName(),
      windows: BrowserWindow.getAllWindows().map((w) => w.getTitle()),
    }));
    expect(main.name).toBe("Shatter");
    expect(main.windows).toEqual(["Shatter"]);
  } finally {
    await close();
  }
});

test("the default user-data folder is named Shatter", async () => {
  const { app, configHome, close } = await launch({ defaultUserData: true });
  try {
    const userData = await app.evaluate(({ app: a }) => a.getPath("userData"));
    expect(resolve(userData)).toBe(resolve(join(configHome, "Shatter")));
    expect(existsSync(userData)).toBe(true);
  } finally {
    await close();
  }
});

test("a tray icon with the tooltip Shatter and the coloured icon", async () => {
  const { app, close } = await launch();
  try {
    const tray = await app.evaluate(({ Tray }) => {
      const hook = (globalThis as unknown as { __shatterMain?: MainHook }).__shatterMain;
      const t = hook?.tray as InstanceType<typeof Tray> | undefined;
      return {
        hook: hook !== undefined,
        isTray: t instanceof Tray,
        alive: t instanceof Tray ? !t.isDestroyed() : false,
        toolTip: hook?.trayToolTip,
        icon: hook?.trayIcon,
      };
    });
    expect(tray.hook, "globalThis.__shatterMain with SHATTER_E2E=1").toBe(true);
    expect(tray.isTray).toBe(true);
    expect(tray.alive).toBe(true);
    expect(tray.toolTip).toBe("Shatter");
    expect(typeof tray.icon).toBe("string");
    const icon = resolve(tray.icon as string);
    expect([join(iconsDir, "icon.png"), join(iconsDir, "icon.ico")]).toContain(icon);
    expect(same(icon, designIcon(icon.endsWith(".ico") ? "icon.ico" : "icon.png"))).toBe(true);
  } finally {
    await close();
  }
});

test("the window icon is electron/icons/icon.png (icon.ico on Windows)", async () => {
  const { app, close } = await launch();
  try {
    const windowIcon = await app.evaluate(() => (globalThis as unknown as { __shatterMain?: MainHook }).__shatterMain?.windowIcon);
    expect(typeof windowIcon).toBe("string");
    const icon = resolve(windowIcon as string);
    const allowed = process.platform === "win32" ? [join(iconsDir, "icon.png"), join(iconsDir, "icon.ico")] : [join(iconsDir, "icon.png")];
    expect(allowed).toContain(icon);
    expect(same(icon, designIcon(icon.endsWith(".ico") ? "icon.ico" : "icon.png"))).toBe(true);
  } finally {
    await close();
  }
});
