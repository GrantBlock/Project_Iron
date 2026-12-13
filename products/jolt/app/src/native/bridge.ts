// SPDX-License-Identifier: AGPL-3.0-only
// T1: the type of `window.jolt`, the only thing the Electron preload (electron/preload.cjs) exposes to the page,
// and the IPC channel names behind it (Collide's bridge pattern, renamed). Later tasks add channels.

import type { NettingState } from "./agentClient";
import type { JoltSettings } from "./settings";
export type { NettingState } from "./agentClient";
export type { JoltSettings } from "./settings";

/** Request/reply channels (`ipcRenderer.invoke`), keyed by bridge method. */
export const INVOKE_CHANNELS = {
  "settings.get": "jolt:settings-get",
  "settings.save": "jolt:settings-save",
  "netting.status": "jolt:netting-status",
} as const;
export type InvokeMethod = keyof typeof INVOKE_CHANNELS;

/** Main-to-page messages (`webContents.send`), keyed by bridge event. */
export const EVENT_CHANNELS = {
  "netting.status": "jolt:netting-changed",
} as const;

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
  /** T2: the Netting state the main process's Agent client sees (src/native/agentClient.ts). */
  netting: {
    /** The state now: exactly `{ state, coreReachable }`. */
    status(): Promise<NettingState>;
    /** `cb` on every change; returns the unsubscribe function. */
    onStatus(cb: (s: NettingState) => void): () => void;
  };
}

/** The top-level keys of `window.jolt`, sorted (the "preload" tests in native.test.ts keep electron/preload.cjs in step). */
export const BRIDGE_KEYS = ["netting", "settings"] as const;
