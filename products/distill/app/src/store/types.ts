// SPDX-License-Identifier: AGPL-3.0-only
// The one store interface over Local and Shared libraries (T3 contract).
/** T10: "ai-manual" = an AI-origin write to a note body that is not `ai: enabled` (the write gate). */
export type StoreErrorCode = "not-found" | "exists" | "protected" | "bad-path" | "offline" | "no-host" | "unauthorized" | "invalid" | "ai-manual";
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
/** T8: a Shared conflict may name the last writer's device (`pc`, from the host's 409). */
export type WriteResult = { ok: true; rev: string } | { ok: false; conflict: true; serverRev: string; pc?: string };
export interface TrashEntry { trashPath: string; originalPath: string; deletedAt: string }
/** T8: a Shared event may carry the new `rev` and the writer's device name `pc`. */
export type WatchEvent = { type: "create" | "change" | "delete"; path: string; rev?: string; pc?: string };
/** T4: "unauthorized" when the host refuses the device token (or there is none): "sign in again". */
export type StoreStatus = "local" | "online" | "offline" | "no-host" | "unauthorized";
export interface Watcher { ready: Promise<void>; close(): void }
export interface Store {
  /** `links`: also list symlinks and other non-regular entries, flagged `link` (Share / Make local refuses them). */
  list(folder: string, opts?: { links?: boolean }): Promise<Entry[]>;
  /** T8: a Shared read may name the last writer's device (`pc`, header X-Distill-PC of the host). */
  read(path: string): Promise<{ bytes: Uint8Array; rev: string; pc?: string }>;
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
