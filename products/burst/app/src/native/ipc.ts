// SPDX-License-Identifier: AGPL-3.0-only
// The main process's logic (B01), bundled to dist-electron/native.cjs by `pnpm build` (vite.electron.config.ts) and
// required by electron/main.cjs. Electron's modules are passed in, never imported, so this file runs in unit tests.

import { loadSettings, saveSettings, type Settings, type SettingsIo } from "./settings";

export { loadSettings, saveSettings, SettingsSchema, FILE_NAME as SETTINGS_FILE } from "./settings";

export interface IpcMainLike {
  handle(channel: string, fn: (event: { senderFrame?: { url?: string } | null }, ...args: unknown[]) => unknown): void;
  removeHandler(channel: string): void;
}

export interface IpcDeps {
  ipcMain: IpcMainLike;
  version: string;
  /** True when the URL is the app's own page. */
  isAppUrl: (url: string | undefined) => boolean;
  /** B04: the Netting origin and device token the page reads data with (null when none is configured). */
  netting?: { url: string; token: string } | null;
  /** B06: where settings.json lives (app.getPath("userData")) and the fs/path modules; null = no saving. */
  settings?: { dir: string; io: SettingsIo } | null;
  /** B06: the device id that counts as "this device" (dev: BURST_THIS_DEVICE), or null for the page's default. */
  thisDeviceId?: string | null;
}

/** B06, e2e only: the URL and token in the fake server's start-up line ("… on http://127.0.0.1:N (token: Bearer T)"). */
export function parseFakeBanner(line: string): { url: string; token: string } | null {
  const m = /on (http:\/\/(?:127\.0\.0\.1|localhost):\d+) \(token: Bearer ([^)\s]+)\)/.exec(line);
  return m ? { url: m[1], token: m[2] } : null;
}

/** B04: the one Netting origin the app may reach. Dev builds (not packaged): BURST_NETTING_URL if it is plain http on
 *  this machine, else the fake's fixed port http://127.0.0.1:4317; the token comes from BURST_NETTING_TOKEN (main.cjs). Packaged: none until the real
 *  core's port and device pairing exist (ISSUES). Returns the origin (scheme://host:port) or null. */
export function nettingOrigin(raw: string | undefined, packaged: boolean): string | null {
  if (packaged) return null;
  try {
    const u = new URL(raw || "http://127.0.0.1:4317");
    if (u.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** The page's Content-Security-Policy: only the app itself, plus connect-src to the Netting origin when there is one.
 *  B08: the same origin's `ws://` form too (the live channel `/api/live`). `netting` is a loopback http origin and only
 *  set in dev (nettingOrigin returns null when packaged), so ws:// is allowed in dev only and to that one origin. */
export function contentSecurityPolicy(netting: string | null): string {
  const ws = netting && netting.startsWith("http://") ? ` ws://${netting.slice("http://".length)}` : "";
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src 'self'${netting ? ` ${netting}${ws}` : ""}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export type Reply<T> = { ok: true; value: T } | { ok: false; error: string };

export const CHANNELS = { info: "burst:info", config: "burst:config", settings: "burst:settings", saveSettings: "burst:save-settings" } as const;

/** Registers the handlers; every handler checks event.senderFrame's URL. Returns closeAll() for window-all-closed. */
export function registerIpc(deps: IpcDeps): { closeAll(): void } {
  deps.ipcMain.handle(CHANNELS.info, (event): Reply<{ name: "Burst"; version: string }> => {
    if (!deps.isAppUrl(event.senderFrame?.url)) return { ok: false, error: "forbidden" };
    return { ok: true, value: { name: "Burst", version: deps.version } };
  });
  deps.ipcMain.handle(CHANNELS.config, (event): Reply<{ nettingUrl: string | null; token: string | null; thisDeviceId: string | null }> => {
    if (!deps.isAppUrl(event.senderFrame?.url)) return { ok: false, error: "forbidden" };
    return { ok: true, value: { nettingUrl: deps.netting?.url ?? null, token: deps.netting?.token ?? null, thisDeviceId: deps.thisDeviceId ?? null } };
  });
  deps.ipcMain.handle(CHANNELS.settings, (event): Reply<Settings | null> => {
    if (!deps.isAppUrl(event.senderFrame?.url)) return { ok: false, error: "forbidden" };
    return { ok: true, value: deps.settings ? loadSettings(deps.settings.dir, deps.settings.io) : null };
  });
  deps.ipcMain.handle(CHANNELS.saveSettings, (event, value): Reply<boolean> => {
    if (!deps.isAppUrl(event.senderFrame?.url)) return { ok: false, error: "forbidden" };
    if (!deps.settings) return { ok: false, error: "settings are not available" };
    return saveSettings(deps.settings.dir, deps.settings.io, value) ? { ok: true, value: true } : { ok: false, error: "invalid settings" };
  });
  return {
    closeAll() {
      for (const c of Object.values(CHANNELS)) deps.ipcMain.removeHandler(c);
    },
  };
}

// B07: the external-link guard, bundled with the IPC into dist-electron/native.cjs for electron/main.cjs.
export { externalLinks, isRepoGithubUrl, navigationGuards } from "./links";
export { distFileFor, fileUrlInside, isInside } from "./paths";
