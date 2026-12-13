// SPDX-License-Identifier: AGPL-3.0-only
// The one `platform` interface (T1): everything that touches disk, the Netting Agent or the OS goes through it.
// desktop.ts calls the preload bridge window.distill; web.ts is a stub.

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
  status: "local" | "online" | "offline" | "no-host";
  notes: string[];
}

export interface StoreEntry { name: string; path: string; kind: "file" | "dir"; rev?: string }
export type StoreWriteResult = { ok: true; rev: string } | { ok: false; conflict: true; serverRev: string };
export interface StoreWatchEvent { type: "create" | "change" | "delete"; path: string }

/**
 * T5: a library's files through the T3 store (main process). Paths are library-relative with "/"; a rejection is an
 * Error whose message starts with the store error code and ": ".
 */
export interface PlatformStore {
  list(library: string, folder: string): Promise<StoreEntry[]>;
  read(library: string, path: string): Promise<{ bytes: Uint8Array; rev: string }>;
  /** Makes parent folders; rejects "exists". */
  create(library: string, path: string, bytes: Uint8Array): Promise<{ rev: string }>;
  write(library: string, path: string, bytes: Uint8Array, opts: { baseRev: string }): Promise<StoreWriteResult>;
  /** `newName` with .md; the note's `.assets/` goes along. */
  rename(library: string, path: string, newName: string): Promise<{ path: string }>;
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
}
