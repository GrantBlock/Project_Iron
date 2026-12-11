// T1: the type of `window.frag`, the only thing the Electron preload (electron/preload.cjs) exposes to the page,
// and the IPC channel names behind it (the pattern of the snip tool's bridge, renamed). Later tasks add channels.

import type { FragSettings } from "./settings";
import type { Snapshot } from "./snap";
export type { FragSettings } from "./settings";
export type { Snapshot } from "./snap";

/** Request/reply channels (`ipcRenderer.invoke`), keyed by bridge method. */
export const INVOKE_CHANNELS = {
  "settings.get": "frag:settings-get",
  "settings.save": "frag:settings-save",
  "snap.take": "frag:snap-take",
} as const;

/** Main-to-page events (`ipcRenderer.on`). */
export const EVENT_CHANNELS = {
  "snap.taken": "frag:snap-taken",
} as const;
export type InvokeMethod = keyof typeof INVOKE_CHANNELS;

/** What every invoke channel answers; the preload turns `ok: false` into a rejected promise with `error` as its message. */
export type IpcReply<T = unknown> = { ok: true; value: T } | { ok: false; error: string };

/** `window.frag` (electron/preload.cjs). */
export interface FragBridge {
  settings: {
    /** settings.json in the user-data folder (%APPDATA%/Frag/), with the defaults for anything missing. */
    get(): Promise<FragSettings>;
    /** Checks and writes settings.json; resolves with what was saved. */
    save(settings: FragSettings): Promise<FragSettings>;
  };
  snap: {
    /** The Frag circle: minimize Frag if open, capture the circle's screen, bring Frag back (snap.ts). */
    take(): Promise<Snapshot>;
    /** Frag's window hears about each snapshot here; returns a function that stops listening. */
    onTaken(listener: (snapshot: Snapshot) => void): () => void;
  };
}

/** The top-level keys of `window.frag`, sorted (preload.test.ts keeps the preload in step). */
export const BRIDGE_KEYS = ["settings", "snap"] as const;
