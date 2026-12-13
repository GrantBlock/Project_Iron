// SPDX-License-Identifier: AGPL-3.0-only
// T1: the type of `window.jolt`, the only thing the Electron preload (electron/preload.cjs) exposes to the page,
// and the IPC channel names behind it (Collide's bridge pattern, renamed). Later tasks add channels.

import type { JoltSettings } from "./settings";
export type { JoltSettings } from "./settings";

/** Request/reply channels (`ipcRenderer.invoke`), keyed by bridge method. */
export const INVOKE_CHANNELS = {
  "settings.get": "jolt:settings-get",
  "settings.save": "jolt:settings-save",
} as const;
export type InvokeMethod = keyof typeof INVOKE_CHANNELS;

/** What every invoke channel answers; the preload turns `ok: false` into a rejected promise with `error` as its message. */
export type IpcReply<T = unknown> = { ok: true; value: T } | { ok: false; error: string };

/** `window.jolt` (electron/preload.cjs). */
export interface JoltBridge {
  settings: {
    /** settings.json in the user-data folder (%APPDATA%/Jolt/), with the defaults for anything missing. */
    get(): Promise<JoltSettings>;
    /** Checks and writes settings.json; resolves with what was saved. */
    save(settings: JoltSettings): Promise<JoltSettings>;
  };
}

/** The top-level keys of `window.jolt`, sorted (the "preload" tests in native.test.ts keep electron/preload.cjs in step). */
export const BRIDGE_KEYS = ["settings"] as const;
