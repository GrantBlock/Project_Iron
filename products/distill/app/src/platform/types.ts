// SPDX-License-Identifier: AGPL-3.0-only
// The one `platform` interface (T1): everything that touches disk, the Netting Agent or the OS goes through it.
// desktop.ts calls the preload bridge window.distill; web.ts is a stub.
import type { HandoffApp } from "../model/apps";
import type { AiAction } from "../ai/model";
import type { SaveInput, SaveResult, SettingsLoad } from "../settings/store";
import type { ConflictRequest, ConflictResolution, ResolveResult, SyncSnapshot } from "../sync/types";

export interface PlatformInfo {
  kind: "desktop" | "web";
  version: string;
}

/** A library as the shell sees it (T3). `notes`: library-relative paths of its `.md` files, hidden folders left out. */
export interface LibraryView {
  id: string;
  name: string;
  scope: "local" | "shared";
  isObsidianVault: boolean;
  reachable: boolean;
  /** T4: "unauthorized" = the host refused the device token ("Sign in again"). `reachable` only when "online" (Shared). */
  status: "local" | "online" | "offline" | "no-host" | "unauthorized";
  notes: string[];
}

/** `unsupported`: a name Distill refuses (":" or a trailing dot or space); listed, never opened (T4). */
export interface StoreEntry { name: string; path: string; kind: "file" | "dir"; rev?: string; unsupported?: true }
export interface TrashItem { trashPath: string; originalPath: string; deletedAt: string }
export type StoreWriteResult = { ok: true; rev: string } | { ok: false; conflict: true; serverRev: string };
export interface StoreWatchEvent { type: "create" | "change" | "delete"; path: string }

/**
 * T5: a library's files through the T3 store (main process). Paths are library-relative with "/"; a rejection is an
 * Error whose message starts with the store error code and ": ".
 */
export interface PlatformStore {
  list(library: string, folder: string): Promise<StoreEntry[]>;
  read(library: string, path: string): Promise<{ bytes: Uint8Array; rev: string }>;
  /** Makes parent folders; rejects "exists". T10: `origin: "ai"` marks a write an AI action makes (the store's gate, "ai-manual"). */
  create(library: string, path: string, bytes: Uint8Array, opts?: { origin?: "ai" }): Promise<{ rev: string }>;
  write(library: string, path: string, bytes: Uint8Array, opts: { baseRev: string; origin?: "ai" }): Promise<StoreWriteResult>;
  /** `newName` with .md; the note's `.assets/` goes along. */
  rename(library: string, path: string, newName: string): Promise<{ path: string }>;
  /** T4: a folder (and its parents). */
  mkdir(library: string, path: string): Promise<void>;
  /** T4: a note and its `<note>.assets/` to `to` in the same library; "exists" leaves both places untouched. */
  move(library: string, path: string, to: string): Promise<{ path: string }>;
  /** T4: to `.distill/trash/<date>/…` with its `.assets/`; a second copy of the same day is numbered. */
  delete(library: string, path: string): Promise<{ trashPath: string }>;
  /** T4: back to the original path ("exists" if taken; nothing lost). */
  restore(library: string, trashPath: string): Promise<{ path: string }>;
  listTrash(library: string): Promise<TrashItem[]>;
  /** T4: removes a trash copy for good (Local; Shared may reject "invalid"). */
  purge(library: string, trashPath: string): Promise<void>;
  /** T4, Share / Make local: the note and its `.assets/` land in the other library, then leave the first. */
  transfer(fromLibrary: string, path: string, toLibrary: string, toPath: string): Promise<{ path: string }>;
}

/** T8: sync of Shared libraries (main process), test/T8-CONTRACT.md "Platform and bridge". */
export interface PlatformSync {
  /** null when the bridge has no `sync` member (web build, the browser tests' fake bridges). */
  state(): Promise<SyncSnapshot | null>;
  /** Every new snapshot; returns the unsubscribe. */
  onChange(cb: (s: SyncSnapshot) => void): () => void;
  conflict(library: string, path: string): Promise<ConflictRequest | null>;
  /** A malformed resolution throws before the bridge is called. */
  resolve(library: string, path: string, r: ConflictResolution): Promise<ResolveResult>;
}
/** T8: Jolt's conflict window (ISSUES 8): the bridge's `jolt` when it has one, else the in-app window. null = closed with no choice. */
export interface PlatformJolt {
  resolveConflict(req: ConflictRequest): Promise<ConflictResolution | null>;
}

/** T7: the search index cache text, `<userData>/search-index/index.json` (test/T7-CONTRACT.md "The cache"). */
export interface PlatformSearchCache {
  /** The file's text as it is, or null when there is none (or the bridge has no cache). */
  load(): Promise<string | null>;
  save(text: string): Promise<void>;
}

/** T14: per-device settings (test/T14-CONTRACT.md "Platform and bridge"). The page never reads a secret back. */
export interface PlatformSettings {
  /** null when the bridge has no `settings` member (web build, the browser tests' older fake bridges). */
  load(): Promise<SettingsLoad | null>;
  /** One Save: the whole settings, and the key only when it changes (a string sets it, null removes it, absent keeps it). */
  save(input: SaveInput): Promise<SaveResult>;
}
/** T14: a library as `libraries.json` holds it (T3). */
export interface LibraryRecord { id: string; name: string; root: string; scope: "local" | "shared"; isObsidianVault: boolean }
/** T14: Settings › Libraries over the T3 API; each call is one change, outside One Save (A). */
export interface PlatformLibraryAdmin {
  list(): Promise<LibraryRecord[]>;
  add(input: { name: string; root: string; scope: "local" | "shared" }): Promise<LibraryRecord>;
  remove(id: string): Promise<void>;
  rename(id: string, name: string): Promise<LibraryRecord>;
  /** The OS folder dialog; null when closed with no choice. */
  pick(): Promise<string | null>;
}

/** T9 (test/T9-CONTRACT.md "The platform"): which integration backends answer now. */
export interface IntegrationStatus { agent: boolean; host: boolean }
/** T9: a file chosen in Jolt's picker; `path` is the Jolt path after the scheme (no "..", no "\\", not empty). */
export interface JoltPick { scope: "local" | "shared"; path: string; name: string; device?: string }
/** T9: a Jolt clip; never carries `secret` (flagged clips are dropped before the page sees them). */
export interface Clip {
  id: string;
  kind: "text" | "markdown" | "code" | "image";
  /** The clip's text, or an image clip's caption. */
  text?: string;
  mime?: string;
  /** Image clips only. */
  bytes?: Uint8Array;
  app: string;
  device: string;
  createdAt: string;
}
export interface FragSessionInfo { id: string; title: string; startedAt: string; endedAt?: string; device: string; shots: number }
export interface FragSession { id: string; title: string; startedAt: string; endedAt?: string; device: string; summary: string; shots: { id: string; name: string; mime: string; bytes: Uint8Array }[] }
/** T9: Jolt and Collide through the Netting Agent, clips and Frag through the Netting core (main process). */
export interface PlatformIntegrations {
  /** Never throws: no bridge member, a rejection or a wrong shape is { agent: false, host: false }. */
  status(): Promise<IntegrationStatus>;
  jolt: {
    /** null = Jolt's window closed with no choice. */
    pick(req: { types: string[] }): Promise<JoltPick | null>;
    reveal(req: { library: string; path: string }): Promise<void>;
  };
  /** One way (O12): resolves undefined whatever the bridge answers. */
  apps: { open(req: { app: HandoffApp; library: string; path: string }): Promise<void> };
  /** Default limit 50; flagged secrets dropped here as well (A). */
  clips(limit?: number): Promise<Clip[]>;
  /** The same as `clips`, with how many flagged clips this page dropped itself (the panel's `clips-hidden-note`, A). */
  listClips(limit?: number): Promise<{ clips: Clip[]; hidden: number }>;
  frag: { sessions(): Promise<FragSessionInfo[]>; session(id: string): Promise<FragSession> };
}

/** T10 (test/T10-CONTRACT.md "The platform"): which AI service answers now. */
export interface AiStatus { host: boolean; claude: boolean }
export interface AiRunRequest { action: AiAction; noteId: string; selection?: string; input: string }
export interface AiRunResult { service: "core" | "claude"; text: string }
/** T10: AI through Netting core or the device's own Claude connection (main process). The page never sees a key, a token or a URL. */
export interface PlatformAi {
  /** null = the bridge has no `ai` member (the web build, the older fake bridges). Never throws: a rejection or a wrong shape = both false. */
  status(): Promise<AiStatus | null>;
  /** Checked both ways; a bad request throws before the bridge. */
  run(req: AiRunRequest): Promise<AiRunResult>;
}

/** T12 (test/T12-CONTRACT.md "Platform and bridge"): the pen is offered only where the bridge declares `ink`. */
export interface PlatformInk {
  /** { available: true } only when `window.distill.ink` is { version: 1 }; never throws. */
  status(): Promise<{ available: boolean }>;
}

/** T16 (test/T16-CONTRACT.md "Platform and bridge"): the recorder is offered only where the bridge declares `audio`. */
export interface PlatformAudio {
  /** { available: true } only when `window.distill.audio` is { version: 1 }; never throws. */
  status(): Promise<{ available: boolean }>;
}
export interface TranscribeJobInfo { id: string; state: "queued" | "running" | "done" | "failed"; path: string; transcriptPath?: string }
/** T16: transcription through the Netting core only (never the direct Claude connection). */
export interface PlatformTranscribe {
  /** Never throws: no member, a rejection or a wrong shape = { host: false, model: null }. */
  status(): Promise<{ host: boolean; model: string | null }>;
  /** The library-relative path of the audio file; rejects without a host or a model ("unavailable: ..."). */
  start(req: { library: string; path: string }): Promise<{ jobId: string }>;
  job(jobId: string): Promise<TranscribeJobInfo>;
}

export interface Platform {
  info(): Promise<PlatformInfo>;
  /** T3: the libraries in per-device settings. Web: throws "not available on web". */
  libraries(): Promise<LibraryView[]>;
  /** T5. Web: every member throws "not available on web". */
  store: PlatformStore;
  /**
   * T5: changes made by other programs under a library; returns the unsubscribe. Own writes are not reported.
   * `onError` is called (once) when the watch could not start; the subscription is then gone.
   */
  watch(library: string, cb: (e: StoreWatchEvent) => void, onError?: (e: Error) => void): () => void;
  /**
   * T5 (review r1 must-fix 1): before the window closes or the app quits, the desktop shell calls `flush` and waits
   * (bounded) for it; it resolves true when every note's text is on disk. Returns the unsubscribe. Web: throws.
   */
  onFlushRequest(flush: () => Promise<boolean>): () => void;
  /** T8. */
  sync: PlatformSync;
  /** T8. */
  jolt: PlatformJolt;
  /** T7. Web: both members reject "not available on web". */
  searchCache: PlatformSearchCache;
  /** T14. Web: load() answers null, save() rejects "not available on web". */
  settings: PlatformSettings;
  /** T14. Web: every member rejects "not available on web". */
  libraryAdmin: PlatformLibraryAdmin;
  /** T9. Web: status() answers { agent: false, host: false }, every other member rejects "not available on web". */
  integrations: PlatformIntegrations;
  /** T10. Web: status() answers null, run() rejects "not available on web". */
  ai: PlatformAi;
  /** T12. Web: { available: false }. */
  ink: PlatformInk;
  /** T16. Web stub: { available: false }. */
  audio: PlatformAudio;
  /** T16. Web stub: status { host: false, model: null }, start and job reject "not available on web". */
  transcribe: PlatformTranscribe;
}
