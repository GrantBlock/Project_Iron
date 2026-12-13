// SPDX-License-Identifier: AGPL-3.0-only
// T1: the tray icon (the flame icon outside the app, ISSUES 3). Tooltip "Jolt"; a click shows the
// window; the menu has Open Jolt and Quit Jolt. Electron's Tray and Menu are passed in, so this is unit-tested
// with fakes. With JOLT_E2E=1 (never in a packaged app) electron/main.cjs puts what was passed here on
// globalThis.__joltMain (reference/HOOK.md), since Electron has no getters for a tray's tooltip or icon.

import { APP_NAME } from "./shell";

/** The tray icon file: icon.ico on Windows (sharp at every tray size), else icon.png. */
export function trayIconFile(platform: string): "icon.ico" | "icon.png" {
  return platform === "win32" ? "icon.ico" : "icon.png";
}

/** The window icon file: icon.png (Windows takes the .exe's icon.ico for the taskbar once installed). */
export const WINDOW_ICON_FILE = "icon.png";

export interface TrayLike {
  setToolTip(text: string): void;
  setContextMenu(menu: unknown): void;
  on(event: "click" | "double-click", listener: () => void): unknown;
}

export interface MenuItemTemplate {
  label: string;
  click: () => void;
}

export interface TrayDeps<T extends TrayLike> {
  /** new Tray(iconPath). */
  createTray: (iconPath: string) => T;
  /** Menu.buildFromTemplate. */
  buildMenu: (template: MenuItemTemplate[]) => unknown;
  /** Absolute path of electron/icons/. */
  iconsDir: string;
  path: { join(...parts: string[]): string };
  platform: string;
  /** Bring the window to the front (create it if it was closed). */
  showWindow: () => void;
  quit: () => void;
}

export interface CreatedTray<T> {
  tray: T;
  toolTip: string;
  icon: string;
}

export function createTray<T extends TrayLike>(deps: TrayDeps<T>): CreatedTray<T> {
  const icon = deps.path.join(deps.iconsDir, trayIconFile(deps.platform));
  const tray = deps.createTray(icon);
  const toolTip = APP_NAME;
  tray.setToolTip(toolTip);
  tray.setContextMenu(
    deps.buildMenu([
      { label: `Open ${APP_NAME}`, click: deps.showWindow },
      { label: `Quit ${APP_NAME}`, click: deps.quit },
    ]),
  );
  tray.on("click", deps.showWindow);
  return { tray, toolTip, icon };
}
