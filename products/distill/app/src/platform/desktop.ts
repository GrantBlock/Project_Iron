// SPDX-License-Identifier: AGPL-3.0-only
// The desktop implementation of the platform interface (T1): calls the preload bridge window.distill
// (electron/preload.cjs). Replies are checked here before the app uses them.
import { z } from "zod";
import type { LibraryView, Platform, PlatformInfo, StoreEntry, StoreWatchEvent, StoreWriteResult, TrashItem } from "./types";

export interface DistillBridge {
  info(): Promise<PlatformInfo>;
  libraries(): Promise<unknown>;
  store: {
    list(library: string, folder: string): Promise<unknown>;
    read(library: string, path: string): Promise<unknown>;
    create(library: string, path: string, bytes: Uint8Array): Promise<unknown>;
    write(library: string, path: string, bytes: Uint8Array, opts: { baseRev: string }): Promise<unknown>;
    rename(library: string, path: string, newName: string): Promise<unknown>;
    mkdir(library: string, path: string): Promise<unknown>;
    move(library: string, path: string, to: string): Promise<unknown>;
    delete(library: string, path: string): Promise<unknown>;
    restore(library: string, trashPath: string): Promise<unknown>;
    listTrash(library: string): Promise<unknown>;
    purge(library: string, trashPath: string): Promise<unknown>;
    transfer(fromLibrary: string, path: string, toLibrary: string, toPath: string): Promise<unknown>;
  };
  watch(library: string, cb: (e: unknown) => void, onError?: (message: string) => void): () => void;
  /** Electron's preload only (the browser e2e's fake bridge has none): the close/quit flush. */
  onFlush?(flush: () => Promise<boolean>): () => void;
}

declare global {
  interface Window {
    distill?: DistillBridge;
  }
}

const bridge = (): DistillBridge => {
  if (typeof window === "undefined" || !window.distill) throw new Error("The Distill desktop shell is not available: start Distill from its app.");
  return window.distill;
};

const libraryView = z.object({
  id: z.string(),
  name: z.string(),
  scope: z.enum(["local", "shared"]),
  isObsidianVault: z.boolean(),
  reachable: z.boolean(),
  status: z.enum(["local", "online", "offline", "no-host", "unauthorized"]),
  notes: z.array(z.string()),
});
const entry = z.object({ name: z.string(), path: z.string(), kind: z.enum(["file", "dir"]), rev: z.string().optional(), unsupported: z.literal(true).optional() });
const trashed = z.object({ trashPath: z.string() });
const trashItem = z.object({ trashPath: z.string(), originalPath: z.string(), deletedAt: z.string() });
const bytes = z.instanceof(Uint8Array);
const read = z.object({ bytes, rev: z.string() });
const created = z.object({ rev: z.string() });
const written = z.union([z.object({ ok: z.literal(true), rev: z.string() }), z.object({ ok: z.literal(false), conflict: z.literal(true), serverRev: z.string() })]);
const moved = z.object({ path: z.string() });
const watchEvent = z.object({ type: z.enum(["create", "change", "delete"]), path: z.string() });

export const desktop: Platform = {
  libraries: async (): Promise<LibraryView[]> => z.array(libraryView).parse(await bridge().libraries()),
  info: async () => {
    const i = await bridge().info();
    return { kind: "desktop", version: i.version };
  },
  store: {
    list: async (library, folder): Promise<StoreEntry[]> => z.array(entry).parse(await bridge().store.list(library, folder)),
    read: async (library, path) => read.parse(await bridge().store.read(library, path)),
    create: async (library, path, b) => created.parse(await bridge().store.create(library, path, b)),
    write: async (library, path, b, opts): Promise<StoreWriteResult> => written.parse(await bridge().store.write(library, path, b, { baseRev: opts.baseRev })),
    rename: async (library, path, newName) => moved.parse(await bridge().store.rename(library, path, newName)),
    mkdir: async (library, path) => void (await bridge().store.mkdir(library, path)),
    move: async (library, path, to) => moved.parse(await bridge().store.move(library, path, to)),
    delete: async (library, path) => trashed.parse(await bridge().store.delete(library, path)),
    restore: async (library, trashPath) => moved.parse(await bridge().store.restore(library, trashPath)),
    listTrash: async (library): Promise<TrashItem[]> => z.array(trashItem).parse(await bridge().store.listTrash(library)),
    purge: async (library, trashPath) => void (await bridge().store.purge(library, trashPath)),
    transfer: async (from, path, to, toPath) => moved.parse(await bridge().store.transfer(from, path, to, toPath)),
  },
  watch: (library, cb, onError) =>
    bridge().watch(
      library,
      (e) => {
        const r = watchEvent.safeParse(e);
        if (r.success) cb(r.data as StoreWatchEvent);
      },
      (message) => onError?.(new Error(typeof message === "string" ? message : "invalid: watch failed")),
    ),
  onFlushRequest: (flush) => {
    const b = bridge();
    return typeof b.onFlush === "function" ? b.onFlush(async () => (await flush()) === true) : () => undefined;
  },
};

/** True inside the Electron window (the preload bridge is there). */
export const hasDesktopBridge = (): boolean => typeof window !== "undefined" && typeof window.distill === "object" && window.distill !== null;
