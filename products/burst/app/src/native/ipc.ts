// SPDX-License-Identifier: AGPL-3.0-only
// The main process's logic (B01), bundled to dist-electron/native.cjs by `pnpm build` (vite.electron.config.ts) and
// required by electron/main.cjs. Electron's modules are passed in, never imported, so this file runs in unit tests.

export interface IpcMainLike {
  handle(channel: string, fn: (event: { senderFrame?: { url?: string } | null }, ...args: unknown[]) => unknown): void;
  removeHandler(channel: string): void;
}

export interface IpcDeps {
  ipcMain: IpcMainLike;
  version: string;
  /** True when the URL is the app's own page. */
  isAppUrl: (url: string | undefined) => boolean;
}

export type Reply<T> = { ok: true; value: T } | { ok: false; error: string };

export const CHANNELS = { info: "burst:info" } as const;

/** Registers the handlers; every handler checks event.senderFrame's URL. Returns closeAll() for window-all-closed. */
export function registerIpc(deps: IpcDeps): { closeAll(): void } {
  deps.ipcMain.handle(CHANNELS.info, (event): Reply<{ name: "Burst"; version: string }> => {
    if (!deps.isAppUrl(event.senderFrame?.url)) return { ok: false, error: "forbidden" };
    return { ok: true, value: { name: "Burst", version: deps.version } };
  });
  return {
    closeAll() {
      for (const c of Object.values(CHANNELS)) deps.ipcMain.removeHandler(c);
    },
  };
}
