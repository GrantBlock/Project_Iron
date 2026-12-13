// SPDX-License-Identifier: AGPL-3.0-only
// The one store interface over Local and Shared libraries (T3 contract).
export type StoreErrorCode = "not-found" | "exists" | "protected" | "bad-path" | "offline" | "no-host" | "unauthorized" | "invalid";
export class StoreError extends Error {
  code: StoreErrorCode;
  constructor(code: StoreErrorCode, message?: string) {
    super(message ?? code);
    this.code = code;
    this.name = "StoreError";
  }
}
/** `unsupported`: a name `normPath` refuses (":" or a trailing dot or space, ISSUES 25); listed, never hidden, never opened (T4). */
/** `link` (T4 review r1): a symlink or other non-regular entry, listed only with `list(folder, { links: true })`, never followed. */
export interface Entry { name: string; path: string; kind: "file" | "dir"; rev?: string; unsupported?: true; link?: true }
export type WriteResult = { ok: true; rev: string } | { ok: false; conflict: true; serverRev: string };
export interface TrashEntry { trashPath: string; originalPath: string; deletedAt: string }
export type WatchEvent = { type: "create" | "change" | "delete"; path: string };
/** T4: "unauthorized" when the host refuses the device token (or there is none): "sign in again". */
export type StoreStatus = "local" | "online" | "offline" | "no-host" | "unauthorized";
export interface Watcher { ready: Promise<void>; close(): void }
export interface Store {
  /** `links`: also list symlinks and other non-regular entries, flagged `link` (Share / Make local refuses them). */
  list(folder: string, opts?: { links?: boolean }): Promise<Entry[]>;
  read(path: string): Promise<{ bytes: Uint8Array; rev: string }>;
  create(path: string, bytes: Uint8Array): Promise<{ rev: string }>;
  write(path: string, bytes: Uint8Array, opts: { baseRev: string }): Promise<WriteResult>;
  mkdir(path: string): Promise<void>;
  move(path: string, to: string): Promise<{ path: string }>;
  rename(path: string, newName: string): Promise<{ path: string }>;
  delete(path: string): Promise<{ trashPath: string }>;
  restore(trashPath: string): Promise<{ path: string }>;
  listTrash(): Promise<TrashEntry[]>;
  purge(trashPath: string): Promise<void>;
  status(): Promise<StoreStatus>;
  watch(cb: (e: WatchEvent) => void): Watcher;
  close(): Promise<void>;
}
