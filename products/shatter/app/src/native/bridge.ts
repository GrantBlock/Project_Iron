// T1: the type of `window.shatter`, the only thing the Electron preload (electron/preload.cjs) exposes to the page,
// and the IPC channel names behind it (the pattern of the snip tool's bridge, renamed). T2 adds sessions, the access
// password and the folder picker.
import type { Clip, ClipPreview } from "./clip";
import type { LocalClip } from "./clipboard/types";
import type { CollideFoldersState } from "./collide/folders";
import type { CollideOpened, CollideRef } from "./collide/files";
import type { FragSettings } from "../frag/settings";
import type { RuntimeEvent, RuntimeStatus } from "./runtime";
import type { NewSession, Session, SessionPatch } from "./session";
import type { SettingsInput, ShatterSettings } from "./settings";
import type { VpnSnapshot } from "./vpnWatcher";
import type { NewSummary, Summary } from "./summary";
import type { UnsortedRow } from "./handoff/service";
import type { Shortcut } from "./shortcut";
import type { OpenResult } from "./shortcuts/opener";
import type { VncOpened, VncOpenOptions } from "./vnc/service";
import type { ScanResult } from "./ports/scanner";
import type { PortTarget } from "./ports/service";
import type { SavedChat } from "./savedChat";
import type { ChatOpenResult } from "./helper/chat";
import type { BuildsStatus } from "./builds/service";

export type { ShatterSettings } from "./settings";
export type { RuntimeEvent, RuntimeStatus } from "./runtime";
export type { NewSession, Session, SessionEvent, SessionPatch } from "./session";
export type { VpnNode, VpnSnapshot, VpnState } from "./vpnWatcher";
export type { Clip, ClipPreview } from "./clip";
export type { LocalClip } from "./clipboard/types";
export type { NewSummary, Summary } from "./summary";
export type { UnsortedRow } from "./handoff/service";
export type { Shortcut, ShortcutType } from "./shortcut";
export type { OpenResult } from "./shortcuts/opener";
export type { VncOpened, VncOpenOptions } from "./vnc/service";
export type { ScanResult } from "./ports/scanner";
export type { PortTarget } from "./ports/service";
export type { SavedChat } from "./savedChat";
export type { ChatOpenResult } from "./helper/chat";
export type { BuildApp, BuildsStatus } from "./builds/service";

/** T5: Settings → Clipboard (clip count per session, storage limit per PC in MB). */
export interface ClipLimitsPrefs {
  clipCount: number;
  storageLimitMB: number;
}
/** T5: another PC's recent clip as Pull lists it. */
export interface PeerClip {
  pc: string;
  clip: ClipPreview;
}
export type { CollideFoldersState } from "./collide/folders";
export type { CollideOpened, CollideRef } from "./collide/files";
export type { FragSettings } from "../frag/settings";

/** Request/reply channels (`ipcRenderer.invoke`), keyed by bridge method. */
export const INVOKE_CHANNELS = {
  "settings.get": "shatter:settings-get",
  "settings.save": "shatter:settings-save",
  "sessions.list": "shatter:sessions-list",
  "sessions.create": "shatter:sessions-create",
  "sessions.update": "shatter:sessions-update",
  "sessions.remove": "shatter:sessions-remove",
  "sessions.exportZip": "shatter:sessions-export-zip",
  "host.status": "shatter:host-status",
  "host.setPassword": "shatter:host-set-password",
  "dialog.chooseFolder": "shatter:dialog-choose-folder",
  "vpn.status": "shatter:vpn-status",
  "vpn.connect": "shatter:vpn-connect",
  "vpn.disconnect": "shatter:vpn-disconnect",
  "clips.list": "shatter:clips-list",
  "clips.setActive": "shatter:clips-set-active",
  "clipboard.copies": "shatter:clipboard-copies",
  "clipboard.pin": "shatter:clipboard-pin",
  "clipboard.unpin": "shatter:clipboard-unpin",
  "clipboard.clipText": "shatter:clipboard-clip-text",
  "clipboard.open": "shatter:clipboard-open",
  "clipboard.peerClips": "shatter:clipboard-peer-clips",
  "clipboard.pull": "shatter:clipboard-pull",
  "clipboard.limits": "shatter:clipboard-limits",
  "clipboard.setLimits": "shatter:clipboard-set-limits",
  "collide.folders": "shatter:collide-folders",
  "collide.saveFolders": "shatter:collide-save-folders",
  "collide.open": "shatter:collide-open",
  "collide.save": "shatter:collide-save",
  "summaries.list": "shatter:summaries-list",
  "summaries.body": "shatter:summaries-body",
  "summaries.add": "shatter:summaries-add",
  "inbox.unsorted": "shatter:inbox-unsorted",
  "shortcuts.list": "shatter:shortcuts-list",
  "shortcuts.save": "shatter:shortcuts-save",
  "shortcuts.open": "shatter:shortcuts-open",
  "shortcuts.openWindow": "shatter:shortcuts-open-window",
  "shortcuts.setInput": "shatter:shortcuts-set-input",
  "vnc.open": "shatter:vnc-open",
  "vnc.send": "shatter:vnc-send",
  "vnc.close": "shatter:vnc-close",
  "vnc.password": "shatter:vnc-password",
  "ports.scan": "shatter:ports-scan",
  "ports.connect": "shatter:ports-connect",
  "chats.list": "shatter:chats-list",
  "chats.save": "shatter:chats-save",
  "chats.open": "shatter:chats-open",
  "builds.status": "shatter:builds-status",
  "builds.start": "shatter:builds-start",
  "builds.stop": "shatter:builds-stop",
  "frag.settings": "shatter:frag-settings",
  "frag.saveSettings": "shatter:frag-save-settings",
} as const;
export type InvokeMethod = keyof typeof INVOKE_CHANNELS;

/** Main → page pushes (`webContents.send`). */
export const EVENT_CHANNELS = {
  sessions: "shatter:sessions-event",
  vpn: "shatter:vpn-event",
  clips: "shatter:clip-added",
  clipRemoved: "shatter:clip-removed",
  copies: "shatter:copies-changed",
  summaries: "shatter:summary-added",
  unsorted: "shatter:inbox-unsorted-changed",
  vncData: "shatter:vnc-data",
  vncClosed: "shatter:vnc-closed",
  portOpen: "shatter:port-open",
} as const;

/** What every invoke channel answers; the preload turns `ok: false` into a rejected promise with `error` as its message. */
export type IpcReply<T = unknown> = { ok: true; value: T } | { ok: false; error: string };

/** `window.shatter` (electron/preload.cjs). */
export interface ShatterBridge {
  settings: {
    /** settings.json in the user-data folder (%APPDATA%/Shatter/), with the defaults for anything missing. */
    get(): Promise<ShatterSettings>;
    /** Checks and writes settings.json, then applies it (host server, save location, connection); resolves with what was saved. */
    save(settings: SettingsInput): Promise<ShatterSettings>;
  };
  /** T2: the sessions of the Shatter host: in process on the host, over HTTP on a Connected PC. */
  sessions: {
    list(): Promise<Session[]>;
    create(input: NewSession): Promise<Session>;
    update(id: string, patch: SessionPatch): Promise<Session>;
    remove(id: string): Promise<void>;
    /** Asks where to save `<slug>.zip` and writes it; resolves with the file, or null when cancelled. */
    exportZip(id: string): Promise<string | null>;
    /** Every change (this PC's or another's), or "resync" (list again); returns a function that stops listening. */
    onEvent(listener: (e: RuntimeEvent) => void): () => void;
  };
  /** T2: the host server and the access password (never sent back to the page). */
  host: {
    status(): Promise<RuntimeStatus>;
    /** Sets (or with "" clears) the access password for this PC's mode. */
    setPassword(password: string): Promise<RuntimeStatus>;
  };
  dialog: {
    /** The OS folder picker; the chosen folder or null. */
    chooseFolder(current?: string): Promise<string | null>;
  };
  /** T3: the mesh VPN (Tailscale CLI in the main process, polled every 2 s). Never the Tailscale login. */
  vpn: {
    status(): Promise<VpnSnapshot>;
    /** `tailscale up`; resolves with the snapshot after it (state "off" with a message when it failed). */
    connect(): Promise<VpnSnapshot>;
    /** `tailscale down`; resolves with the snapshot after it. */
    disconnect(): Promise<VpnSnapshot>;
    /** Every snapshot change; returns a function that stops listening. */
    onChange(listener: (s: VpnSnapshot) => void): () => void;
  };
  /** T4: the communal clips on the Shatter host. */
  clips: {
    /** The session's communal clips, oldest first. */
    list(sessionId: string): Promise<Clip[]>;
    /** Tells main which session is in front (new items from the watched folders go to it). */
    setActive(sessionId: string | null): Promise<void>;
    /** Every clip stored on the host (the host's clip-added event); returns a function that stops listening. */
    onAdded(listener: (clip: Clip) => void): () => void;
    /** T5: every clip unpinned on the host (clip-removed). */
    onRemoved(listener: (e: { id: string; sessionId: string }) => void): () => void;
  };
  /** T5: this PC's Copies (clipboard capture in main), Pin, Unpin, Pull and the clip limits. */
  clipboard: {
    copies(sessionId: string): Promise<LocalClip[]>;
    /** The Copies changed (a copy, a pull, a pin, the limits). */
    onChanged(listener: () => void): () => void;
    pin(clipId: string): Promise<Clip>;
    unpin(sessionId: string, clipId: string): Promise<void>;
    clipText(sessionId: string, clipId: string): Promise<string | null>;
    /** Saves the pinned clip's file to a temporary folder and opens it with its app. */
    open(sessionId: string, clipId: string): Promise<void>;
    peerClips(sessionId: string): Promise<PeerClip[]>;
    pull(sessionId: string, pc: string, clipId: string): Promise<LocalClip>;
    limits(): Promise<ClipLimitsPrefs>;
    setLimits(l: ClipLimitsPrefs): Promise<ClipLimitsPrefs>;
  };
  /** T4: Settings → Collide folders (the watched folders; [] = the default folder). */
  collide: {
    folders(): Promise<CollideFoldersState>;
    saveFolders(folders: string[]): Promise<CollideFoldersState>;
    /** S2: a Collide tab's file, by clip id or by path; main checks it is in the session folder or a Collide folder. */
    open(ref: CollideRef): Promise<CollideOpened>;
    /** S2: write the bytes Collide's own writer made to saveTarget(file) (a PNG snip: the .collide beside it). */
    save(ref: { sessionId: string; file: string }, bytes: Uint8Array): Promise<{ file: string }>;
    /** S2 (A): the path of a dropped file (Electron webUtils.getPathForFile); "" when it has none. */
    pathOf?(file: File): string;
  };
  /** T6: session summaries on the Shatter host. */
  summaries: {
    /** The session's summaries, oldest first. */
    list(sessionId: string): Promise<Summary[]>;
    /** One summary's Markdown. */
    body(sessionId: string, summaryId: string): Promise<string>;
    /** Save a summary (refused when the safety filter flags it). */
    add(sessionId: string, summary: NewSummary): Promise<Summary>;
    /** Every summary stored on the host (summary-added); returns a function that stops listening. */
    onAdded(listener: (summary: Summary) => void): () => void;
  };
  /** T6: this PC's inbox (`<home>/Shatter/inbox`). */
  inbox: {
    /** The files in unsorted/ (matched no session). */
    unsorted(): Promise<UnsortedRow[]>;
    onUnsorted(listener: (rows: UnsortedRow[]) => void): () => void;
  };
  /** T7: the session's source shortcuts (shortcuts.json on the host) and their openers. */
  shortcuts: {
    list(sessionId: string): Promise<Shortcut[]>;
    /** Replace the whole list (checked on the host); resolves with what was saved. */
    save(sessionId: string, list: Shortcut[]): Promise<Shortcut[]>;
    /** Open a saved shortcut by id: main reads its target, runs the path checks and opens folder / app /
     *  claude-code with shell.openPath; web and vnc come back for the window to show. Rejects with the reason. */
    open(sessionId: string, shortcutId: string): Promise<Exclude<OpenResult, { ok: false }>>;
    /** A web shortcut the viewing area could not embed, in a window of its own (no Shatter features in it). */
    openWindow(sessionId: string, shortcutId: string): Promise<void>;
    /** Review round 1: whether the keyboard may reach a <webview> guest (Control) or not (View only, the default):
     *  main drops every key of a guest in before-input-event until its view is switched to Control. */
    setInput(webContentsId: number, control: boolean): Promise<void>;
  };
  /** T8: embedded VNC. Main reads the shortcut by id, checks the target (this PC or a mesh node), starts the Shatter
   *  helper when the target is this PC and nothing answers yet, and pipes the bytes (noVNC's channel) over IPC. */
  vnc: {
    /** `port`: used only when the shortcut's target has none (Settings → VNC ports, else 5900); `options` the window's
     *  Settings → UltraVNC settings file. */
    open(sessionId: string, shortcutId: string, port: number, options?: VncOpenOptions): Promise<VncOpened>;
    send(id: string, data: Uint8Array): Promise<void>;
    /** Closes the view's connection; stops this PC's VNC server only when the helper started it. */
    close(id: string): Promise<void>;
    /** The helper's VNC password, only for a view of a server the helper started (the server asked for it). */
    password(id: string): Promise<string | null>;
    onData(listener: (id: string, data: Uint8Array) => void): () => void;
    onClosed(listener: (id: string, reason: string | null) => void): () => void;
  };
  /** T9: Open port. Main scans (only on request, only a node of the mesh as it is now, R8) and checks every opened
   *  node:port (a node of the mesh); `shatter open-port` arrives as onOpen for the session in front. */
  ports: {
    scan(node: string): Promise<ScanResult>;
    /** Checks node:port and keeps it for the session (a vnc one is then opened by id `port-<node>-<port>`). */
    connect(sessionId: string, node: string, port: number, kind?: "web" | "vnc"): Promise<PortTarget>;
    onOpen(listener: (e: { sessionId: string; node: string; port: number }) => void): () => void;
  };
  /** T10: the session's saved chats (saved-chats.json on the host) and the helper request. */
  chats: {
    list(sessionId: string): Promise<SavedChat[]>;
    /** Replace the whole list (checked on the host, chatRef included); resolves with what was saved. */
    save(sessionId: string, list: SavedChat[]): Promise<SavedChat[]>;
    /** Ask the Shatter helper on the chat's PC to bring the chat to the front: main reads the chat by id from
     *  saved-chats.json and checks its chatRef again. Never rejects for a missing or failing helper (R9). */
    showChat(sessionId: string, chatId: string): Promise<ChatOpenResult>;
  };
  /** S13: this PC's Project Iron demo launcher (main calls http://127.0.0.1:4400; the page sends app names only).
   *  Shatter never runs a process itself: Start and Stop are launcher calls. */
  builds: {
    /** The launcher's apps; never rejects (offline: { online: false, apps: [] }). */
    status(): Promise<BuildsStatus>;
    /** A name of the last status answer only; rejects with the launcher's message, or "not running". */
    start(name: string): Promise<{ name: string; status: string }>;
    stop(name: string): Promise<{ name: string; status: string }>;
  };
  /** S6: Settings → Frag (frag.json per PC in the user-data folder; never in a session folder or synced). */
  frag: {
    settings(): Promise<FragSettings>;
    /** Checked in main; a refused value rejects with the field's message. Resolves with what was stored. */
    saveSettings(v: FragSettings): Promise<FragSettings>;
  };
}

/** The top-level keys of `window.shatter`, sorted (preload.test.ts keeps the preload in step). */
export const BRIDGE_KEYS = ["builds", "chats", "clipboard", "clips", "collide", "dialog", "frag", "host", "inbox", "ports", "sessions", "settings", "shortcuts", "summaries", "vnc", "vpn"] as const;
