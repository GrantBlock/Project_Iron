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
export interface Entry { name: string; path: string; kind: "file" | "dir"; rev?: string }
export type WriteResult = { ok: true; rev: string } | { ok: false; conflict: true; serverRev: string };
export interface TrashEntry { trashPath: string; originalPath: string; deletedAt: string }
export type WatchEvent = { type: "create" | "change" | "delete"; path: string };
export type StoreStatus = "local" | "online" | "offline" | "no-host";
export interface Watcher { ready: Promise<void>; close(): void }
export interface Store {
  list(folder: string): Promise<Entry[]>;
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
