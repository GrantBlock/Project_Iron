// T1: the type of `window.shatter`, the only thing the Electron preload (electron/preload.cjs) exposes to the page,
// and the IPC channel names behind it (the pattern of the snip tool's bridge, renamed). Later tasks add channels.

import type { ShatterSettings } from "./settings";
export type { ShatterSettings } from "./settings";

/** Request/reply channels (`ipcRenderer.invoke`), keyed by bridge method. */
export const INVOKE_CHANNELS = {
  "settings.get": "shatter:settings-get",
  "settings.save": "shatter:settings-save",
} as const;
export type InvokeMethod = keyof typeof INVOKE_CHANNELS;

/** What every invoke channel answers; the preload turns `ok: false` into a rejected promise with `error` as its message. */
export type IpcReply<T = unknown> = { ok: true; value: T } | { ok: false; error: string };

/** `window.shatter` (electron/preload.cjs). */
export interface ShatterBridge {
  settings: {
    /** settings.json in the user-data folder (%APPDATA%/Shatter/), with the defaults for anything missing. */
    get(): Promise<ShatterSettings>;
    /** Checks and writes settings.json; resolves with what was saved. */
    save(settings: ShatterSettings): Promise<ShatterSettings>;
  };
}

/** The top-level keys of `window.shatter`, sorted (preload.test.ts keeps the preload in step). */
export const BRIDGE_KEYS = ["settings"] as const;
