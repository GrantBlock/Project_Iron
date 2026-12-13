// SPDX-License-Identifier: AGPL-3.0-only
// The main process's IPC over the T3 store (T5, ISSUES 21). Bundled by vite.electron.config.ts to
// dist-electron/native.cjs and loaded by electron/main.cjs; Electron, fs and the paths are passed in.
// Every handler checks that the call comes from the app's own page (event.senderFrame, ISSUES 25 nit 13) and checks
// its input before the store sees it. Replies are { ok: true, value } or { ok: false, error: "<code>: <detail>" }.
import type { IpcMain, IpcMainInvokeEvent, WebContents } from "electron";
import { z } from "zod";
import { createLibraries, type Library } from "./libraries";
import { createLocalStore } from "../store/local";
import { StoreError, type Store, type Watcher } from "../store/types";

type Fs = typeof import("node:fs");
type Reply = { ok: true; value: unknown } | { ok: false; error: string };

export interface IpcDeps {
  ipcMain: Pick<IpcMain, "handle">;
  fs: Fs;
  /** Electron's userData folder: <userData>/libraries.json. */
  settingsDir: string;
  version: string;
  /** True for a URL of the app's own page (distill://app/ or the dev server). */
  isAppUrl(url: string): boolean;
}

const MAX_NOTES = 5000;
const lib = z.string().min(1).max(200);
const relPath = z.string().max(4096);
const bytes = z.instanceof(Uint8Array);
const subId = z.string().min(1).max(100);

export function registerIpc(deps: IpcDeps): { closeAll(): void } {
  const { fs, ipcMain } = deps;
  const libraries = createLibraries({ fs, settingsDir: deps.settingsDir });
  const stores = new Map<string, { root: string; store: Store }>();
  const watchers = new Map<string, { w: Watcher; sender: WebContents }>();

  const storeFor = async (id: string): Promise<Store> => {
    const l = (await libraries.list()).find((x) => x.id === id);
    if (!l) throw new StoreError("not-found", `library ${id}`);
    if (l.scope !== "local") throw new StoreError("no-host", "no Netting host is configured");
    const cached = stores.get(id);
    if (cached && cached.root === l.root) return cached.store;
    if (cached) void cached.store.close();
    const store = createLocalStore({ library: { id: l.id, root: l.root }, fs });
    stores.set(id, { root: l.root, store });
    return store;
  };

  /** Library-relative paths of the `.md` files, without `.assets/` folders and hidden folders (the store hides those). */
  const listNotes = async (store: Store): Promise<string[]> => {
    const out: string[] = [];
    const walk = async (folder: string, depth: number) => {
      if (depth > 32 || out.length >= MAX_NOTES) return;
      for (const e of await store.list(folder)) {
        if (e.kind === "dir") {
          if (!/\.assets$/i.test(e.name)) await walk(e.path, depth + 1);
        } else if (/\.md$/i.test(e.name) && out.length < MAX_NOTES) out.push(e.path);
      }
    };
    await walk("", 0);
    return out.sort();
  };

  const view = async (l: Library) => {
    const base = { id: l.id, name: l.name, scope: l.scope, isObsidianVault: l.isObsidianVault };
    if (l.scope === "shared") return { ...base, reachable: false, status: "no-host", notes: [] as string[] };
    try {
      return { ...base, reachable: true, status: "local", notes: await listNotes(await storeFor(l.id)) };
    } catch {
      return { ...base, reachable: false, status: "local", notes: [] as string[] };
    }
  };

  const errorText = (e: unknown, detail: string): string => {
    if (e instanceof StoreError) return `${e.code}: ${e.message === e.code ? detail : e.message}`;
    if (e instanceof z.ZodError) return "invalid: bad arguments";
    return `invalid: ${e instanceof Error ? e.message : String(e)}`;
  };

  /** Register a handler that only answers the app's own page; `detail` names the path for error messages. */
  const handle = <A extends unknown[]>(channel: string, args: z.ZodType<A>, fn: (a: A, event: IpcMainInvokeEvent) => Promise<unknown> | unknown) => {
    ipcMain.handle(channel, async (event, ...raw): Promise<Reply> => {
      const url = event.senderFrame?.url ?? "";
      if (!deps.isAppUrl(url)) return { ok: false, error: "invalid: not the Distill window" };
      let a: A;
      try {
        a = args.parse(raw);
      } catch (e) {
        return { ok: false, error: errorText(e, "") };
      }
      try {
        return { ok: true, value: await fn(a, event) };
      } catch (e) {
        return { ok: false, error: errorText(e, typeof a[1] === "string" ? a[1] : "") };
      }
    });
  };

  handle("distill:info", z.tuple([]), () => ({ kind: "desktop", version: deps.version }));
  handle("distill:libraries", z.tuple([]), async () => Promise.all((await libraries.list()).map(view)));
  handle("distill:store:list", z.tuple([lib, relPath]), async ([l, folder]) => (await storeFor(l)).list(folder));
  handle("distill:store:read", z.tuple([lib, relPath]), async ([l, p]) => (await storeFor(l)).read(p));
  handle("distill:store:create", z.tuple([lib, relPath, bytes]), async ([l, p, b]) => (await storeFor(l)).create(p, b));
  handle("distill:store:write", z.tuple([lib, relPath, bytes, z.object({ baseRev: z.string().min(1).max(200) }).strict()]), async ([l, p, b, o]) =>
    (await storeFor(l)).write(p, b, { baseRev: o.baseRev }),
  );
  // A note's rename keeps it a note: the new name ends in .md (review r1 item 6); the store refuses folders, "..", etc.
  handle("distill:store:rename", z.tuple([lib, relPath, z.string().min(1).max(255)]), async ([l, p, n]) => {
    if (!/\.md$/i.test(n)) throw new StoreError("bad-path", n);
    return (await storeFor(l)).rename(p, n);
  });
  // Subscription ids are the page's own (w1, w2 …): the map is keyed by the sender too, so one window can never close or
  // replace another window's watcher (review r1 item 7).
  const watchKey = (event: IpcMainInvokeEvent, id: string) => `${event.sender.id}\n${id}`;
  handle("distill:watch", z.tuple([lib, subId]), async ([l, id], event) => {
    const store = await storeFor(l);
    const sender = event.sender;
    const key = watchKey(event, id);
    watchers.get(key)?.w.close();
    const w = store.watch((e) => {
      if (!sender.isDestroyed()) sender.send("distill:watch-event", id, { type: e.type, path: e.path });
    });
    const entry = { w, sender };
    watchers.set(key, entry);
    sender.once("destroyed", () => {
      if (watchers.get(key) !== entry) return;
      w.close();
      watchers.delete(key);
    });
    try {
      await w.ready;
    } catch (e) {
      w.close();
      if (watchers.get(key) === entry) watchers.delete(key);
      throw e;
    }
    return true;
  });
  handle("distill:unwatch", z.tuple([subId]), ([id], event) => {
    const key = watchKey(event, id);
    watchers.get(key)?.w.close();
    watchers.delete(key);
    return true;
  });

  return {
    closeAll() {
      for (const { w } of watchers.values()) w.close();
      watchers.clear();
      for (const { store } of stores.values()) void store.close();
      stores.clear();
    },
  };
}
