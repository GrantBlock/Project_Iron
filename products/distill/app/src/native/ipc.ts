// SPDX-License-Identifier: AGPL-3.0-only
// The main process's IPC over the T3 store (T5, ISSUES 21; T4 adds Shared libraries and the sidebar's members). Bundled by vite.electron.config.ts to
// dist-electron/native.cjs and loaded by electron/main.cjs; Electron, fs and the paths are passed in.
// Every handler checks that the call comes from the app's own page (event.senderFrame, ISSUES 25 nit 13) and checks
// its input before the store sees it. Replies are { ok: true, value } or { ok: false, error: "<code>: <detail>" }.
import type { IpcMain, IpcMainInvokeEvent, WebContents } from "electron";
import { z } from "zod";
import { createLibraries, LibraryError, type Library } from "./libraries";
import { createSettingsStore, type CredentialStore } from "../settings/store";
import { createLocalStore } from "../store/local";
import { createSharedStore } from "../store/shared";
import { transferNote } from "../store/transfer";
import { StoreError, type Store, type Watcher } from "../store/types";
import { createSyncEngine, type DrainStep, type SyncEngine } from "../sync/engine";
import { conflictResolution, type SyncSnapshot } from "../sync/types";
import { IntegrationError, registerIntegrations } from "./integrations";
import { AiError, registerAi } from "./ai";
import { TranscribeError, registerTranscribe } from "./transcribe";
import { parseNote } from "../model";
import { hostname } from "node:os";
import { join } from "node:path";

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
  /**
   * T4 (A): the Netting host for Shared libraries, or null (every Shared library is then "no-host"). Run 1 takes it from
   * the environment only when unpackaged with DISTILL_E2E=1 (electron/main.cjs); the token is never written anywhere.
   */
  netting?: { url: string; token: string; getToken?: () => Promise<string> } | null;
  /**
   * T9 (A): the Netting Agent on this PC (Jolt's picker and reveal, Collide's open), or null. Run 1 takes it from DISTILL_AGENT_URL /
   * DISTILL_AGENT_TOKEN only when unpackaged with DISTILL_E2E=1 (electron/main.cjs); the real Agent at 127.0.0.1:3800 replaces it later.
   */
  agent?: { url: string; token: string } | null;
  /** T8: this PC's name (header X-Distill-PC on every request); default the OS host name. */
  pcName?: string;
  /** T8: how often the host is probed and the queue drained (A: 2000 ms). */
  syncIntervalMs?: number;
  /** T8 test hook: awaited at each drain step, never caught (electron/main.cjs's killDrain). */
  onDrainStep?(step: DrainStep): void | Promise<void>;
  /**
   * T14: the OS credential store for the Claude key (test/T14-CONTRACT.md "The credential bridge"); null = this computer has none
   * (a key is then refused). electron/main.cjs passes Electron safeStorage, or the tests' fake file store.
   */
  credentials?: CredentialStore | null;
  /** T14: the OS folder dialog for Settings › Libraries (Electron `dialog.showOpenDialog`); absent = null. */
  pickFolder?(sender: WebContents): Promise<string | null>;
  /**
   * T10 (A): the device's direct Claude endpoint, or null. Run 1 takes it from DISTILL_CLAUDE_URL only when unpackaged with
   * DISTILL_E2E=1 (loopback only, electron/main.cjs); the key is read from `credentials` at each request, never from here.
   */
  claude?: { url: string } | null;
  /** T10: the AI limit (A: 120 000 ms). */
  aiTimeoutMs?: number;
  /** T13: the fetch the Shared stores and the AI module use (the web build's can be aborted at unmount); default the global fetch. */
  fetch?: typeof fetch;
}

// T15: the demo gate, for electron/main.cjs.
export { DEMO_FLAG, demoEnabled, demoStartUrl, distillDemoOf } from "./demo";
// T14 re-exports for electron/main.cjs (it loads this bundle only).
export { createFileCredentials, createSafeStorageCredentials } from "../settings/credentials";

const MAX_NOTES = 5000;
/** Review r1 must-fix 2 (A): how long `distill:libraries` waits for a Shared library's probe before it answers without it. */
export const SHARED_WAIT_MS = 300;
const lib = z.string().min(1).max(200);
const relPath = z.string().max(4096);
const bytes = z.instanceof(Uint8Array);
const subId = z.string().min(1).max(100);
/** T14: a library error in words (the page shows them). */
const LIBRARY_WORDS: Record<LibraryError["code"], string> = {
  "not-found": "that folder or library does not exist",
  duplicate: "that folder is already a library",
  invalid: "enter a folder and a name (1 to 80 characters)",
};
/** T14: `distill:settings:save`'s one argument, strict; the key itself is checked by the store (never echoed). */
const saveArg = z
  .object({ settings: z.unknown().refine((v) => v !== undefined), claudeKey: z.union([z.string().max(65536), z.null()]).optional() })
  .strict();
const libraryAddArg = z.object({ name: z.string().max(200), root: z.string().min(1).max(4096), scope: z.enum(["local", "shared"]) }).strict();

/**
 * T10 (review r1 should-fix 3): the one file an AI-origin write may touch without the note's consent: `ai-notes.md` directly inside a
 * `*.assets/` folder (`<note>.assets/ai-notes.md`). "." and ".." and empty segments never count.
 */
const isAiNotesFile = (p: string): boolean => {
  const segs = p.split("/");
  if (p.includes("\\") || segs.some((s) => s === "." || s === ".." || s === "")) return false;
  return segs.length >= 2 && segs[segs.length - 1] === "ai-notes.md" && /.\.assets$/i.test(segs[segs.length - 2]!);
};
/** T10: anywhere below a `*.assets/` folder (never a note body). */
const inAssetsFolder = (p: string): boolean => p.split("/").slice(0, -1).some((s) => /\.assets$/i.test(s));
/** T10: the note's current front matter parses and says `ai: enabled` (a note that cannot be read counts as manual). */
async function aiEnabled(store: Store, path: string): Promise<boolean> {
  try {
    return parseNote((await store.read(path)).bytes).ai === "enabled";
  } catch {
    return false;
  }
}

export function registerIpc(deps: IpcDeps): { closeAll(): void } {
  const { fs, ipcMain } = deps;
  const libraries = createLibraries({ fs, settingsDir: deps.settingsDir });
  // Sent as the header X-Distill-PC: a name a header can carry, else "unknown" (review r1 nit 3; a host name with
  // characters above U+00FF would make every request throw).
  const headerSafe = (n: string | undefined) => (n && /^[A-Za-z0-9 ._-]{1,64}$/.test(n) ? n : undefined);
  const pcName = headerSafe(deps.pcName) ?? headerSafe(hostname()) ?? "unknown";
  const stores = new Map<string, { root: string; scope: "local" | "shared"; store: Store; synced: Store }>();
  const watchers = new Map<string, { w: Watcher; sender: WebContents }>();

  /** The store the handlers use: a Shared library's goes through the sync layer (cache, queue, conflicts; T8). */
  const storeFor = async (id: string): Promise<Store> => (await entryFor(id)).synced;
  const entryFor = async (id: string): Promise<{ store: Store; synced: Store; scope: "local" | "shared" }> => {
    const l = (await libraries.list()).find((x) => x.id === id);
    if (!l) throw new StoreError("not-found", `library ${id}`);
    const cached = stores.get(id);
    if (cached && cached.root === l.root && cached.scope === l.scope) return cached;
    if (cached) void cached.store.close();
    const netting = deps.netting ?? null;
    const store =
      l.scope === "local"
        ? createLocalStore({ library: { id: l.id, root: l.root }, fs })
        : createSharedStore({ library: { id: l.id, root: l.root }, baseUrl: netting?.url ?? null, credentials: { get: async () => (netting?.getToken ? await netting.getToken() : (netting?.token ?? null)) }, pcName, ...(deps.fetch ? { fetch: deps.fetch } : {}) });
    const synced = l.scope === "shared" && netting ? sync.wrap({ id: l.id, name: l.name, root: l.root }, store) : store;
    const entry = { root: l.root, scope: l.scope, store, synced };
    stores.set(id, entry);
    return entry;
  };

  const sync: SyncEngine = createSyncEngine({
    fs,
    settingsDir: deps.settingsDir,
    hasHost: !!deps.netting,
    pcName,
    intervalMs: deps.syncIntervalMs ?? 2000,
    libraries: async () => (await libraries.list()).filter((l) => l.scope === "shared").map((l) => ({ id: l.id, name: l.name, root: l.root })),
    storeOf: async (id) => (await entryFor(id)).store,
    onDrainStep: deps.onDrainStep,
  });

  /** Library-relative paths of the `.md` files, without `.assets/` folders and hidden folders (the store hides those). */
  const listNotes = async (store: Store): Promise<string[]> => {
    const out: string[] = [];
    const walk = async (folder: string, depth: number) => {
      if (depth > 32 || out.length >= MAX_NOTES) return;
      for (const e of await store.list(folder)) {
        if (e.unsupported) continue;
        if (e.kind === "dir") {
          if (!/\.assets$/i.test(e.name)) await walk(e.path, depth + 1);
        } else if (/\.md$/i.test(e.name) && out.length < MAX_NOTES) out.push(e.path);
      }
    };
    await walk("", 0);
    return out.sort();
  };

  /**
   * Review r1 must-fix 2 (A): a Shared library's probe (status, then its notes) never holds up the answer for long. The answer waits
   * at most SHARED_WAIT_MS for the probe; a slower host is answered with the last result (or, before the first one, "offline" with
   * this PC's cached notes: not reachable yet), and the probe goes on, so the next call (the page asks every 4 s) has its result.
   * One probe per library at a time. A fast host answers as before.
   */
  const probes = new Map<string, { last: SharedPart | null; running: Promise<SharedPart> | null }>();
  type SharedPart = { reachable: boolean; status: Awaited<ReturnType<Store["status"]>>; notes: string[] };
  const probeShared = async (l: Library): Promise<SharedPart> => {
    const store = await storeFor(l.id);
    const status = await store.status();
    // T8: offline, a Shared library lists the notes of this PC's cache (none without a host).
    const cached = () => (deps.netting ? sync.cachedNotes(l.id) : []);
    if (status !== "online") return { reachable: false, status, notes: status === "offline" ? cached() : ([] as string[]) };
    try {
      const notes = await listNotes(store);
      sync.noteListed({ id: l.id, name: l.name, root: l.root }, true);
      return { reachable: true, status, notes };
    } catch (e) {
      const code = e instanceof StoreError && (e.code === "unauthorized" || e.code === "offline") ? e.code : "offline";
      return { reachable: false, status: code, notes: code === "offline" ? cached() : ([] as string[]) };
    }
  };
  const sharedView = async (l: Library): Promise<SharedPart> => {
    const key = `${l.id}\n${l.root}`;
    let p = probes.get(key);
    if (!p) probes.set(key, (p = { last: null, running: null }));
    const entry = p;
    if (!entry.running) {
      entry.running = probeShared(l).then(
        (r) => {
          entry.last = r;
          entry.running = null;
          return r;
        },
        (e: unknown) => {
          entry.running = null;
          throw e;
        },
      );
      // A probe that ends after the answer was sent must not be an unhandled rejection.
      entry.running.catch(() => undefined);
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), SHARED_WAIT_MS)));
    try {
      const r = await Promise.race([entry.running, late]);
      if (r) return r;
    } finally {
      clearTimeout(timer);
    }
    return entry.last ?? { reachable: false, status: "offline", notes: deps.netting ? sync.cachedNotes(l.id) : [] };
  };

  const view = async (l: Library) => {
    const base = { id: l.id, name: l.name, scope: l.scope, isObsidianVault: l.isObsidianVault };
    if (l.scope === "shared") return { ...base, ...(await sharedView(l)) };
    try {
      return { ...base, reachable: true, status: "local", notes: await listNotes(await storeFor(l.id)) };
    } catch {
      return { ...base, reachable: false, status: "local", notes: [] as string[] };
    }
  };

  const errorText = (e: unknown, detail: string): string => {
    if (e instanceof IntegrationError || e instanceof AiError || e instanceof TranscribeError) return `${e.code}: ${e.message}`;
    if (e instanceof LibraryError) return `${e.code}: ${e.message === e.code ? LIBRARY_WORDS[e.code] : e.message}`;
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
  // T10 (T10-6, A): the one write gate. A write or create with `origin: "ai"` may go inside a `*.assets/` folder (AI notes), and to
  // a note body only when that note's current front matter parses and says `ai: enabled`; anything else is "ai-manual" and nothing
  // is written (Local and Shared alike). A write with no origin is the user's and is never refused.
  const originArg = z.object({ origin: z.literal("ai").optional() }).strict();
  handle("distill:store:create", z.union([z.tuple([lib, relPath, bytes]), z.tuple([lib, relPath, bytes, originArg])]), async ([l, p, b, o]) => {
    const store = await storeFor(l);
    if (o?.origin === "ai" && !isAiNotesFile(p)) throw new StoreError("ai-manual", p);
    return store.create(p, b);
  });
  handle("distill:store:write", z.tuple([lib, relPath, bytes, z.object({ baseRev: z.string().min(1).max(200), origin: z.literal("ai").optional() }).strict()]), async ([l, p, b, o]) => {
    const store = await storeFor(l);
    // A note body only when the note says `ai: enabled`; any other file (a picture in `.assets/`, a non-note) never.
    if (o.origin === "ai" && !isAiNotesFile(p) && !(/\.md$/i.test(p) && !inAssetsFolder(p) && (await aiEnabled(store, p)))) throw new StoreError("ai-manual", p);
    return store.write(p, b, { baseRev: o.baseRev });
  });
  // A note's rename keeps it a note: the new name ends in .md (review r1 item 6); the store refuses folders, "..", etc.
  handle("distill:store:rename", z.tuple([lib, relPath, z.string().min(1).max(255)]), async ([l, p, n]) => {
    if (!/\.md$/i.test(n)) throw new StoreError("bad-path", n);
    return (await storeFor(l)).rename(p, n);
  });
  // T4: the sidebar's members (test/T4-CONTRACT.md "The bridge"). Folder rename/move/delete are not offered (A).
  handle("distill:store:mkdir", z.tuple([lib, relPath]), async ([l, p]) => {
    await (await storeFor(l)).mkdir(p);
    return null;
  });
  // A note moved stays a note: the target ends in .md, as for rename (T4 review r1 should-fix 6). Folders are not moved (A).
  handle("distill:store:move", z.tuple([lib, relPath, relPath]), async ([l, p, to]) => {
    if (!/\.md$/i.test(to)) throw new StoreError("bad-path", to);
    return (await storeFor(l)).move(p, to);
  });
  handle("distill:store:delete", z.tuple([lib, relPath]), async ([l, p]) => (await storeFor(l)).delete(p));
  handle("distill:store:restore", z.tuple([lib, relPath]), async ([l, t]) => (await storeFor(l)).restore(t));
  handle("distill:store:listTrash", z.tuple([lib]), async ([l]) => (await storeFor(l)).listTrash());
  handle("distill:store:purge", z.tuple([lib, relPath]), async ([l, t]) => {
    await (await storeFor(l)).purge(t);
    return null;
  });
  // Share / Make local: the copy lands in the target first and is checked, then the note leaves the source: a Local one to
  // its trash (Planner (A), T4 review r1 question 1), a Shared one set aside on the host (src/store/transfer.ts).
  handle("distill:store:transfer", z.tuple([lib, relPath, lib, relPath]), async ([a, p, b, q]) => {
    if (!/\.md$/i.test(p) || !/\.md$/i.test(q)) throw new StoreError("bad-path", q);
    const src = await entryFor(a);
    const dst = await entryFor(b);
    // A Shared note with an open conflict or a queued write stays where it is (review r1 should-fix 2).
    if (src.scope === "shared" && deps.netting) await sync.guard(a, p);
    if (dst.scope === "shared" && deps.netting) await sync.guard(b, q);
    if (a === b) return src.store.move(p, q);
    return transferNote(src.store, p, dst.store, q, { source: src.scope === "local" ? "trash" : "set-aside" });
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

  // T8: sync (test/T8-CONTRACT.md "IPC channels"). Subscriptions are keyed by the sender, as the watchers.
  const syncSubs = new Map<string, () => void>();
  handle("distill:sync:state", z.tuple([]), (): SyncSnapshot => sync.snapshot());
  handle("distill:sync:subscribe", z.tuple([subId]), ([id], event) => {
    const key = watchKey(event, id);
    syncSubs.get(key)?.();
    const sender = event.sender;
    const off = sync.subscribe((s) => {
      if (!sender.isDestroyed()) sender.send("distill:sync-event", id, s);
    });
    syncSubs.set(key, off);
    sender.once("destroyed", () => {
      if (syncSubs.get(key) !== off) return;
      off();
      syncSubs.delete(key);
    });
    return true;
  });
  handle("distill:sync:unsubscribe", z.tuple([subId]), ([id], event) => {
    const key = watchKey(event, id);
    syncSubs.get(key)?.();
    syncSubs.delete(key);
    return true;
  });
  handle("distill:sync:conflict", z.tuple([lib, relPath]), ([l, p]) => sync.conflict(l, p));
  handle("distill:sync:resolve", z.tuple([lib, relPath, conflictResolution]), ([l, p, r]) => sync.resolve(l, p, r));

  // T14: settings (test/T14-CONTRACT.md). A validation failure of a Save is a value ({ ok: false, errors }), not a channel error; no
  // reply and no error text ever carries the key. Libraries change at once through the T3 API and are not part of a Save (A).
  const settings = createSettingsStore({ fs, settingsDir: deps.settingsDir, credentials: deps.credentials ?? null });
  handle("distill:settings:load", z.tuple([]), () => settings.load());
  handle("distill:settings:save", z.tuple([saveArg]), ([a]) => settings.save(a as never));
  handle("distill:libraries:list", z.tuple([]), () => libraries.list());
  handle("distill:libraries:add", z.tuple([libraryAddArg]), ([a]) => libraries.add(a));
  handle("distill:libraries:remove", z.tuple([lib]), async ([id]) => {
    await libraries.remove(id);
    return null;
  });
  handle("distill:libraries:rename", z.tuple([lib, z.string().max(200)]), ([id, name]) => libraries.rename(id, name));
  handle("distill:libraries:pick", z.tuple([]), async (_a, event) => (deps.pickFolder ? deps.pickFolder(event.sender) : null));

  // T9: Jolt, Collide and Frag (test/T9-CONTRACT.md "The main process"), sender-checked like every other channel.
  registerIntegrations({ handle, libraries: () => libraries.list(), netting: deps.netting ?? null, agent: deps.agent ?? null, pcName });
  // T10: AI through Netting core or the device's own Claude connection (test/T10-CONTRACT.md "The main process"), sender-checked as above.
  registerAi({ handle, fs, settingsDir: deps.settingsDir, netting: deps.netting ?? null, claude: deps.claude ?? null, credentials: deps.credentials ?? null, pcName, aiTimeoutMs: deps.aiTimeoutMs, ...(deps.fetch ? { fetch: deps.fetch } : {}) });

  // T16: transcription through the Netting core only (test/T16-CONTRACT.md "The main process"), sender-checked as above.
  registerTranscribe({ handle, libraries: () => libraries.list(), netting: deps.netting ?? null, pcName, ...(deps.fetch ? { fetch: deps.fetch } : {}) });

  // T7: the search index cache (test/T7-CONTRACT.md "The cache"; ISSUES 7: per PC, never in a library, never synced). The main
  // process only keeps the text: `<userData>/search-index/index.json`, written atomically (a temp file in that folder, then a
  // rename); the renderer builds the index and judges the text (version, damage).
  const cacheDir = join(deps.settingsDir, "search-index");
  const cacheFile = join(cacheDir, "index.json");
  // Round 2 (review r1 should-fix 4): loads and saves run one at a time in the order they were asked, so the last save asked is
  // the text on disk (a big earlier save can no longer rename after a later small one), and a load never removes the temp file
  // of a save in flight. A save that a later save has already replaced is not written at all (the later one wins anyway). A
  // failed step never stops the ones after it.
  let cacheSeq = 0;
  let lastSave = 0;
  let cacheChain: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(step: () => Promise<T>): Promise<T> => {
    const run = cacheChain.then(step, step);
    cacheChain = run.catch(() => undefined);
    return run;
  };
  const isTemp = (name: string) => /^\.index-.*\.tmp$/.test(name);
  handle("distill:search-cache:load", z.tuple([]), () =>
    inTurn(async () => {
      // A `.index-*.tmp` is a save that never got its rename (a crash): never loaded, removed here.
      try {
        for (const name of await fs.promises.readdir(cacheDir)) if (isTemp(name)) await fs.promises.rm(join(cacheDir, name), { force: true }).catch(() => undefined);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
      try {
        return await fs.promises.readFile(cacheFile, "utf8");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw e;
      }
    }),
  );
  handle("distill:search-cache:save", z.tuple([z.string().max(512 * 1024 * 1024)]), ([text]) => {
    const mine = ++lastSave;
    return inTurn(async () => {
      if (mine !== lastSave) return null; // a later save was asked: it writes the newer text
      await fs.promises.mkdir(cacheDir, { recursive: true });
      const tmp = join(cacheDir, `.index-${process.pid}-${++cacheSeq}.tmp`);
      try {
        await fs.promises.writeFile(tmp, text, "utf8");
        await fs.promises.rename(tmp, cacheFile);
      } catch (e) {
        await fs.promises.rm(tmp, { force: true }).catch(() => undefined);
        throw e;
      }
      return null;
    });
  });

  return {
    closeAll() {
      sync.close();
      for (const off of syncSubs.values()) off();
      syncSubs.clear();
      for (const { w } of watchers.values()) w.close();
      watchers.clear();
      for (const { store } of stores.values()) void store.close();
      stores.clear();
    },
  };
}
