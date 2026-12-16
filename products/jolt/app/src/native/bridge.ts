// SPDX-License-Identifier: AGPL-3.0-only
// T1: the type of `window.jolt`, the only thing the Electron preload (electron/preload.cjs) exposes to the page,
// and the IPC channel names behind it (Collide's bridge pattern, renamed). Later tasks add channels.

import type { ClipboardBridge } from "../clipboard/source";
import type { PinsBridge } from "../clipboard/pinSource";
import type { PickerBridge } from "../picker/api";
import type { HostAppsBridge } from "../picker/hostApps";
import type { RequestsBridge } from "../picker/requests";
import type { SharedOp, SharedReply } from "../explorer/api";
import type { LocalOp, LocalReply } from "../explorer/local";
import type { KeyfileLogEntry } from "./keyfileLog";
import type { ExplorerMemory } from "../explorer/frequent";
import type { ConflictChoice, ConflictView } from "../explorer/resolve";
import type { NettingState } from "./agentClient";
import type { PickedFile, UploadResult } from "./files";
import type { JoltSettings } from "./settings";
import type { ClipLimits } from "../contract";
export type { NettingState } from "./agentClient";
export type { JoltSettings } from "./settings";

/** Request/reply channels (`ipcRenderer.invoke`), keyed by bridge method. */
export const INVOKE_CHANNELS = {
  "settings.get": "jolt:settings-get",
  "settings.save": "jolt:settings-save",
  "netting.status": "jolt:netting-status",
  // T3: the Shared explorer.
  "shared.call": "jolt:shared-call",
  "explorer.load": "jolt:explorer-load",
  "explorer.save": "jolt:explorer-save",
  "files.upload": "jolt:files-upload",
  "files.pick": "jolt:files-pick",
  // T9b: Add photos / Add snip (images only).
  "files.pickImages": "jolt:files-pick-images",
  "files.save": "jolt:files-save",
  "conflict.answer": "jolt:conflict-answer",
  // T6: the Clipboard panel (src/native/clipboard.ts).
  "clipboard.list": "jolt:clipboard-list",
  "clipboard.content": "jolt:clipboard-content",
  "clipboard.write": "jolt:clipboard-write",
  "clipboard.delete": "jolt:clipboard-delete",
  "clipboard.clear": "jolt:clipboard-clear",
  // T8: a picker window's own request (src/native/picker.ts; only from a picker window), and the main window's approvals.
  "picker.call": "jolt:picker-call",
  "hostApps.registrations": "jolt:hostapps-list",
  "hostApps.decide": "jolt:hostapps-decide",
  // R2-2: the main window's pick requests (src/native/picker.ts requests / answerPick; main window only).
  "requests.list": "jolt:requests-list",
  "requests.answer": "jolt:requests-answer",
  // T4: This PC through the Agent (src/explorer/local.ts, every argument checked), and the key-file log (src/native/keyfileLog.ts).
  "local.call": "jolt:local-call",
  "keyfile.report": "jolt:keyfile-report",
  // T7: pins and other PCs' clips (src/native/pins.ts, every argument checked).
  "pins.list": "jolt:pins-list",
  "pins.peers": "jolt:pins-peers",
  "pins.pin": "jolt:pins-pin",
  "pins.unpin": "jolt:pins-unpin",
  "pins.blob": "jolt:pins-blob",
  "pins.pull": "jolt:pins-pull",
  // T9: Settings' view of the Agent (src/native/settingsMain.ts; every argument checked there).
  "agent.info": "jolt:agent-info",
  "agent.enrolCode": "jolt:agent-enrol-code",
  "agent.newEnrolCode": "jolt:agent-enrol-new",
  "agent.denylist": "jolt:agent-denylist",
  "agent.saveDenylist": "jolt:agent-denylist-save",
  // R2-5: the Agent's clip limits, read back for the Clipboard column's footer note.
  "agent.clipLimits": "jolt:agent-clip-limits",
  // R2-7: the "Netting offline" demo switch (src/native/demo.ts createDemoControl; only while the fakes run, main window).
  "demo.coreOnline": "jolt:demo-core-online",
  "demo.setCoreOnline": "jolt:demo-set-core-online",
} as const;
export type InvokeMethod = keyof typeof INVOKE_CHANNELS;

/** Main-to-page messages (`webContents.send`), keyed by bridge event. */
export const EVENT_CHANNELS = {
  "netting.status": "jolt:netting-changed",
  // T3: the Agent's item.changed, and resolveConflict's window.
  "shared.changed": "jolt:shared-changed",
  "conflict.request": "jolt:conflict-request",
  // T6: clip.captured (stripped) and clip.deleted of the Agent.
  "clipboard.changed": "jolt:clipboard-changed",
  // T8: a registration came or went; a host app asked to show an item (main window only).
  "hostApps.changed": "jolt:hostapps-changed",
  "hostApps.open": "jolt:hostapps-open",
  // R2-2: the open pick requests changed (main window only).
  "requests.changed": "jolt:requests-changed",
  // T7: pin.added, pin.removed, peer.clips.changed, and {type:"reopen"} when the main process's event stream (re)opened.
  "pins.changed": "jolt:pins-changed",
} as const;

/** T6: every channel of window.jolt.clipboard starts with this (the JOLT_E2E IPC log records exactly these). */
export const CLIPBOARD_CHANNEL_PREFIX = "jolt:clipboard-";

/** What every invoke channel answers; the preload turns `ok: false` into a rejected promise with `error` as its message. */
export type IpcReply<T = unknown> = { ok: true; value: T } | { ok: false; error: string };

/** `window.jolt` (electron/preload.cjs). */
export interface JoltBridge {
  settings: {
    /** settings.json in the user-data folder (%APPDATA%/Jolt/), with the defaults for anything missing. */
    get(): Promise<JoltSettings>;
    /** Checks and writes settings.json; resolves with what was saved. T9: the main process then uses a changed Agent
     *  address and pushes the clip limits to the Agent. */
    save(settings: JoltSettings): Promise<JoltSettings>;
  };
  /** T9: Settings' view of the Agent in use (the enrolment code is handed over, never stored). */
  agent: {
    info(): Promise<{ address: string; coreAddress: string | null; enrolled: boolean | null }>;
    enrolCode(): Promise<string | null>;
    newEnrolCode(): Promise<string | null>;
    denylist(): Promise<string[]>;
    saveDenylist(list: string[]): Promise<string[]>;
    /** R2-5: the Agent's current clip limits (GET /v1/settings/clips) for the Clipboard column's footer note. */
    clipLimits?(): Promise<ClipLimits>;
  };
  /** T2: the Netting state the main process's Agent client sees (src/native/agentClient.ts). */
  netting: {
    /** The state now: exactly `{ state, coreReachable }`. */
    status(): Promise<NettingState>;
    /** `cb` on every change; returns the unsubscribe function. */
    onStatus(cb: (s: NettingState) => void): () => void;
  };
  /** T3: Shared (Netting) through the main process's Agent client (src/explorer/api.ts; every argument checked there). */
  shared: {
    call(op: SharedOp, args: unknown[]): Promise<SharedReply>;
    /** `cb` on every item.changed of the Agent (the path, when it has one). */
    onChanged(cb: (path: string | undefined) => void): () => void;
  };
  /** T3: the explorer's memory in explorer.json (user-data folder). */
  explorer: {
    load(): Promise<ExplorerMemory>;
    save(memory: ExplorerMemory): Promise<ExplorerMemory>;
  };
  /** T3: files on this PC's disk (src/native/files.ts). */
  files: {
    upload(args: { paths: string[]; folder: string }): Promise<UploadResult>;
    /** Add files: the native dialog; the picked files with their bytes. */
    pick(): Promise<PickedFile[]>;
    /** T9b: Add photos ({ multiple: true }) / Add snip: the native image dialog; the picked images with their bytes. */
    pickImages(args: { multiple: boolean }): Promise<PickedFile[]>;
    /** Download: the native save dialog; false when cancelled. */
    save(args: { name: string; bytes: Uint8Array }): Promise<boolean>;
  };
  /** T3: the Conflict window of resolveConflict (src/native/conflict.ts). */
  conflict: {
    onRequest(cb: (id: string, view: ConflictView) => void): () => void;
    /** The user's choice; resolves once the main process performed it, with its error text if it failed. */
    answer(id: string, choice: ConflictChoice): Promise<string | undefined>;
  };
  /** T6: the clip history of this PC's Agent; non-clean clips arrive stripped to their stub (test/T6-CONTRACT.md section 4). */
  clipboard: ClipboardBridge;
  /** T7: pins and other PCs' clips through the main process (peer clips arrive without content until Pull). */
  pins: PinsBridge;
  /** T8: a picker window's request (bound to the window by the main process; any other window is refused). */
  picker: PickerBridge;
  /** T8: host apps' registrations waiting for the user, and their `open` requests (main window). R2-2: their pick requests
   *  (the request tabs and Open in <Host>). */
  hostApps: HostAppsBridge & RequestsBridge;
  /** T4: This PC through the main process's Agent client: paths below the Local root only (src/explorer/local.ts). */
  local: {
    call(op: LocalOp, args: unknown[]): Promise<LocalReply>;
  };
  /** T4 (J8): one entry of the page's key-file log for the main process's copy (pattern and action only). */
  keyfile: {
    report(entry: KeyfileLogEntry): Promise<true>;
  };
  /** R2-7: the "Netting offline" demo switch: present only in the main window while the main process runs the fakes
   *  (unpackaged JOLT_FAKES=1, or the packaged demo flavour started with its switch); undefined otherwise. */
  demo?: {
    coreOnline(): Promise<boolean>;
    setCoreOnline(online: boolean): Promise<boolean>;
  };
}

/** R2-7: the main-process argument (webPreferences.additionalArguments, main window only, fakes running) that makes the
 *  preload expose `window.jolt.demo`. */
export const DEMO_CONTROL_ARG = "--jolt-demo-control";

/** The top-level keys of `window.jolt` always present (R2-7's optional `demo` is not one), sorted (the "preload" tests in native.test.ts keep electron/preload.cjs in step). */
export const BRIDGE_KEYS = ["agent", "clipboard", "conflict", "explorer", "files", "hostApps", "keyfile", "local", "netting", "picker", "pins", "settings", "shared"] as const;
