// T1: the type of `window.frag`, the only thing the Electron preload (electron/preload.cjs) exposes to the page,
// and the IPC channel names behind it (the pattern of the snip tool's bridge, renamed). Later tasks add channels.

import type { FragSettings, SettingsInput } from "./settings";
import type { Snapshot } from "./snap";
import type { Answer, AskRequest, EngineStatus } from "./engine";
import type { Thread } from "./threads";
import type { ViewCapture, ViewCaptureRequest } from "./view";
import type { SyncStatus } from "../../../../../packages/scope/sync";
export type { Answer, AskRequest, EngineStatus } from "./engine";
export type { ViewCapture, ViewCaptureRequest } from "./view";
export type { SyncStatus } from "../../../../../packages/scope/sync";
export type { FragSettings } from "./settings";
export type { Snapshot } from "./snap";
export type { Thread, ThreadMessage, ThreadShot } from "./threads";

/** Request/reply channels (`ipcRenderer.invoke`), keyed by bridge method. */
export const INVOKE_CHANNELS = {
  "settings.get": "frag:settings-get",
  "settings.save": "frag:settings-save",
  /** T11: the user data folder and the captures folder, read-only. */
  "settings.paths": "frag:settings-paths",
  "snap.take": "frag:snap-take",
  "engine.status": "frag:engine-status",
  "engine.ask": "frag:engine-ask",
  "threads.save": "frag:threads-save",
  "threads.list": "frag:threads-list",
  "view.capture": "frag:view-capture",
  "sync.status": "frag:sync-status",
  "sync.list": "frag:sync-list",
  "sync.setPassword": "frag:sync-set-password",
} as const;

/** Main-to-page events (`ipcRenderer.on`). */
export const EVENT_CHANNELS = {
  "snap.taken": "frag:snap-taken",
  "sync.changed": "frag:sync-changed",
  /** T9 review round 1: retention deleted these capture files (their full paths) while Frag runs. */
  "view.pruned": "frag:retention-pruned",
} as const;
export type InvokeMethod = keyof typeof INVOKE_CHANNELS;

/** What every invoke channel answers; the preload turns `ok: false` into a rejected promise with `error` as its message. */
export type IpcReply<T = unknown> = { ok: true; value: T } | { ok: false; error: string };

/** T11: settings.paths(). */
export interface SettingsPaths {
  saveLocation: string;
  capturesDir: string;
}

/** `window.frag` (electron/preload.cjs). */
export interface FragBridge {
  engine: {
    /** T4: Netting core, Claude on this PC, or off (engine.ts); checked afresh on every call. */
    status(): Promise<EngineStatus>;
    /** T4: one question; rejects with a plain-language message. imagePath must be inside the captures folder. */
    ask(req: AskRequest): Promise<Answer>;
  };
  settings: {
    /** settings.json in the user-data folder (%APPDATA%/Frag/), with the defaults for anything missing. */
    get(): Promise<FragSettings>;
    /** Checks and writes settings.json; resolves with what was saved. */
    save(settings: SettingsInput): Promise<FragSettings>;
    /** T11: where Frag keeps its files on this PC (app.getPath("userData")) and its captures folder (<userData>/Local/captures).
     *  Optional in the shell (older fakes); the Settings page shows them read-only. */
    paths?(): Promise<SettingsPaths>;
  };
  snap: {
    /** The Frag circle: minimize Frag if open, capture the circle's screen, bring Frag back (snap.ts). */
    take(): Promise<Snapshot>;
    /** Frag's window hears about each snapshot here; returns a function that stops listening. */
    onTaken(listener: (snapshot: Snapshot) => void): () => void;
  };
  /** T6: the threads in <user data>/Local/threads (threads.ts). The shell treats a bridge without it (older test fakes) as memory only. */
  threads: {
    /** Checks and writes thread.json; resolves with the thread as written (no pictures). */
    save(thread: unknown): Promise<Thread>;
    /** Every thread that is not closed, oldest first, with the pictures put back (dataUrl, image). */
    list(): Promise<Thread[]>;
  };
  /** T7: the viewing area's capture into <user data>/Local/captures (view.ts): an opened image file's own picture, or
   *  webContents.capturePage of the stage's rect (a PDF, a Markdown file) or of a hidden page (a web address). Never a
   *  screen, display or window source. Optional in the shell (older test fakes have none). */
  view?: {
    capture(req: ViewCaptureRequest): Promise<ViewCapture>;
    /** T9 review round 1: the capture files retention deleted (daily run); returns a function that stops listening. Optional. */
    onPruned?(listener: (paths: string[]) => void): () => void;
  };
  /** T7: the Shared threads' sync with the Frag host (packages/scope/sync.ts behind hostSync.ts). Optional in the shell. */
  sync?: {
    status(): Promise<SyncStatus>;
    /** The Shared threads: the read cache, the host's, and this PC's queued edits. */
    list(): Promise<Thread[]>;
    /** Fires on any change of the status or of the synced threads; returns a function that stops listening. */
    onStatus(listener: () => void): () => void;
    /** The access password of the saved mode: the host keeps its hash (access.json), a Connected PC keeps it encrypted by
     *  the OS (Electron safeStorage) and refuses to store it when the OS cannot encrypt. */
    setPassword?(password: string): Promise<{ set: boolean }>;
  };
}

/** The top-level keys of `window.frag`, sorted (preload.test.ts keeps the preload in step). */
export const BRIDGE_KEYS = ["engine", "settings", "snap", "sync", "threads", "view"] as const;
