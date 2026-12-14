// SPDX-License-Identifier: AGPL-3.0-only
// T8: the main process's sync layer for Shared libraries (test/T8-CONTRACT.md "Main process: the sync layer"): the per-PC
// Shared cache (<userData>/cache/), the durable offline queue (<userData>/queue/) and its drain in order, 409 -> conflict
// (never an overwrite), the three resolutions, and the snapshot the page shows. It reaches the host only through each
// library's Shared `Store` (src/store/shared.ts, the one place that writes with If-Match), never with a fetch of its own.
import { dirname, join } from "node:path";
import { normPath } from "../store/paths";
import { StoreError, type Entry, type Store, type WatchEvent, type Watcher, type WriteResult } from "../store/types";
import { copyPathFor, trashPathFor } from "./names";
import { createQueue, type WriteQueue } from "./queue";
import type { ConflictInfo, ConflictRequest, ConflictResolution, QueuedWrite, ResolveResult, SyncSnapshot, SyncStateName } from "./types";

type Fs = typeof import("node:fs");
export interface SharedLibrary { id: string; name: string; root: string }
export interface DrainStep { phase: "before-send" | "after-accept"; index: number; path: string }

export interface SyncDeps {
  fs: Fs;
  settingsDir: string;
  /** False when there is no Netting host at all: every Shared library is "no-host" and nothing runs. */
  hasHost: boolean;
  pcName: string;
  intervalMs: number;
  /** The Shared libraries now (libraries.json is read on every call). */
  libraries(): Promise<SharedLibrary[]>;
  /** The raw Shared store of a library (the adapter). */
  storeOf(id: string): Promise<Store>;
  /** Test hook: awaited at each drain step and never caught (a throw or a promise that never settles is a crash). */
  onDrainStep?(step: DrainStep): void | Promise<void>;
  now?: () => Date;
}

interface CacheIndex {
  version: 1;
  files: Record<string, { rev: string; pc?: string }>;
  /**
   * The texts at the revisions this PC last read or wrote (the base of a conflict), newest last. Kept per revision (review
   * r1 should-fix 1): a later read (the index) adds one and never replaces the one a tab or a queued write is based on.
   */
  bases: Record<string, { rev: string; text: string }[]>;
}

/** (A) Bases kept per note beside the ones a queued write or a conflict still uses. */
const LOOSE_BASES = 4;
/** (A) A queued write the host refused with a transient error (5xx, a bad reply) is tried again after 2 s, doubling to 60 s. */
const RETRY_FIRST_MS = 2000;
const RETRY_MAX_MS = 60_000;
/** A refusal that will not change by trying again: the queued write becomes a conflict whose host side is missing. */
const PERMANENT = new Set<string>(["not-found", "bad-path", "protected", "exists"]);

const enc = new TextEncoder();
// A leading BOM stays in the text (review r1 must-fix 2): encoding it again gives EF BB BF, so a note keeps its bytes.
const dec = new TextDecoder("utf-8", { ignoreBOM: true });
const isOffline = (e: unknown) => e instanceof StoreError && e.code === "offline";
const keyOf = (library: string, path: string) => `${library}\n${path}`;
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const isNote = (p: string) => /\.md$/i.test(p) && !p.split("/").some((s) => /\.assets$/i.test(s));
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export interface SyncEngine {
  /** The store the IPC uses for a Shared library: reads from the cache offline, writes queued offline, 409 -> conflict. */
  wrap(lib: SharedLibrary, store: Store): Store;
  snapshot(): SyncSnapshot;
  subscribe(cb: (s: SyncSnapshot) => void): () => void;
  /** The cached notes of a Shared library (its view while the host is offline). */
  cachedNotes(libraryId: string): string[];
  /** The page listed the libraries: fill the caches that were not filled since the host came back. */
  noteListed(lib: SharedLibrary, online: boolean): void;
  conflict(library: string, path: string): Promise<ConflictRequest | null>;
  resolve(library: string, path: string, r: ConflictResolution): Promise<ResolveResult>;
  /**
   * Throws StoreError "protected" when a note must not leave its path yet (review r1 should-fix 2): it has an open conflict
   * ("Resolve the conflict first") or a queued write still waiting or being sent ("Still saving"). Move, rename, delete
   * and Share / Make local ask it first.
   */
  guard(library: string, path: string): Promise<void>;
  close(): void;
}

export function createSyncEngine(deps: SyncDeps): SyncEngine {
  const { fs } = deps;
  const now = deps.now ?? (() => new Date());
  const cacheDir = join(deps.settingsDir, "cache");
  const queue: WriteQueue = createQueue({ fs, dir: join(deps.settingsDir, "queue"), now });
  let closed = false;
  /** null until the first probe answered. */
  let online: boolean | null = null;
  let draining = false;
  /** Conflicts the running drain found (published when it ends). */
  const unpublished = new Set<string>();
  let drainAgain = false;
  let hasShared = false;
  let steps = 0;
  let queuedCount = 0;
  const conflicts = new Map<string, ConflictInfo>();
  /**
   * host path -> the revisions the page may still hold for it (a drain's accepted writes replaced them) and the one the last
   * accepted write made: a provisional revision stays good, also across a re-based entry's second send.
   */
  const aliases = new Map<string, { froms: Set<string>; to: string }>();
  const alias = (path: string, from: string, to: string) => {
    const prev = aliases.get(path);
    const froms = new Set(prev && prev.to === from ? prev.froms : []);
    froms.add(from);
    aliases.set(path, { froms, to });
  };
  /** Queue entry id -> when a transiently refused write is tried again. */
  const retryAt = new Map<string, { at: number; delay: number }>();
  /** host path -> the baseRev of its queue entry (from the last count): those bases are kept. */
  let queuedRevs = new Map<string, string>();
  const indexes = new Map<string, CacheIndex>();
  const feeds = new Map<string, { root: string; w: Watcher }>();
  const filled = new Set<string>();
  const filling = new Map<string, Promise<void>>();
  const subs = new Set<(s: SyncSnapshot) => void>();
  let last = "";

  // ---- the cache on disk -----------------------------------------------------------------------------------------
  // A library id as one folder name: "." and ".." can never name a parent folder.
  const safeId = (id: string) => (/^\.+$/.test(id) ? id.replace(/\./g, "%2E") : encodeURIComponent(id));
  const indexFile = (lib: string) => join(cacheDir, `${safeId(lib)}.json`);
  const fileOf = (lib: string, rel: string) => join(cacheDir, safeId(lib), ...normPath(rel).split("/"));
  const atomicWrite = (file: string, data: Uint8Array | string) => {
    fs.mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  };
  const index = (lib: string): CacheIndex => {
    let ix = indexes.get(lib);
    if (ix) return ix;
    try {
      const raw = JSON.parse(fs.readFileSync(indexFile(lib), "utf8")) as CacheIndex;
      if (raw && raw.version === 1 && raw.files && typeof raw.files === "object" && raw.bases && typeof raw.bases === "object") {
        for (const [k, v] of Object.entries(raw.bases)) if (!Array.isArray(v)) delete raw.bases[k];
        ix = raw;
      }
    } catch {
      /* none yet, or damaged: start empty (the cache is refilled from the host) */
    }
    ix ??= { version: 1, files: {}, bases: {} };
    indexes.set(lib, ix);
    return ix;
  };
  const saveIndex = (lib: string) => {
    try {
      atomicWrite(indexFile(lib), JSON.stringify(index(lib)));
    } catch {
      /* a full disk: the cache is a cache */
    }
  };
  const cachePut = (lib: string, rel: string, bytes: Uint8Array, rev: string, pc?: string) => {
    try {
      atomicWrite(fileOf(lib, rel), bytes);
      index(lib).files[rel] = { rev, ...(pc ? { pc } : {}) };
      saveIndex(lib);
    } catch {
      /* not cacheable (a bad path): reads still go to the host */
    }
  };
  const cacheGet = (lib: string, rel: string): { bytes: Uint8Array; rev: string; pc?: string } | null => {
    const meta = index(lib).files[rel];
    if (!meta) return null;
    try {
      return { bytes: new Uint8Array(fs.readFileSync(fileOf(lib, rel))), rev: meta.rev, ...(meta.pc ? { pc: meta.pc } : {}) };
    } catch {
      return null;
    }
  };
  const cacheDrop = (lib: string, rel: string) => {
    delete index(lib).files[rel];
    try {
      fs.unlinkSync(fileOf(lib, rel));
    } catch {
      /* gone */
    }
    saveIndex(lib);
  };
  const setBase = (lib: string, rel: string, rev: string, text: string) => {
    const ix = index(lib);
    const list = (ix.bases[rel] ?? []).filter((b) => b.rev !== rev);
    list.push({ rev, text });
    const used = new Set<string>();
    const c = conflicts.get(keyOf(lib, rel));
    if (c) used.add(c.mineRev);
    const lb = libs.find((l) => l.id === lib);
    const q = lb ? queuedRevs.get(hostPath(lb, rel)) : undefined;
    if (q) used.add(q);
    // The oldest loose ones go first; a base still used by an entry or a conflict stays.
    let loose = list.filter((b) => !used.has(b.rev)).length;
    ix.bases[rel] = list.filter((b) => {
      if (used.has(b.rev) || loose <= LOOSE_BASES) return true;
      loose--;
      return false;
    });
    saveIndex(lib);
  };
  const baseText = (lib: string, rel: string, rev: string): string | null => index(lib).bases[rel]?.find((b) => b.rev === rev)?.text ?? null;

  // ---- state -------------------------------------------------------------------------------------------------------
  const stateName = (): SyncStateName => {
    if (!deps.hasHost || !hasShared) return "no-host";
    if (online === false) return "offline";
    if (published().length) return "conflict";
    // A write still waiting (a transient refusal tried again later) is never "Synced".
    if (draining || online === null || queuedCount > 0) return "syncing";
    return "online";
  };
  /**
   * The conflicts the page sees. One found by a drain is shown once that drain has ended (A), so a snapshot never says
   * "conflict" while other queued writes of the same drain are still waiting to be sent.
   */
  const published = (): ConflictInfo[] => [...conflicts.entries()].filter(([k]) => !unpublished.has(k)).map(([, c]) => c);
  const snapshot = (): SyncSnapshot => ({ state: stateName(), queued: queuedCount, conflicts: published().map((c) => ({ ...c })) });
  const emit = () => {
    if (closed) return;
    const s = snapshot();
    const j = JSON.stringify(s);
    if (j === last) return;
    last = j;
    for (const cb of [...subs]) cb(snapshot());
  };
  const recount = async () => {
    const list = await queue.list();
    queuedRevs = new Map(list.map((w) => [w.path, w.baseRev]));
    queuedCount = list.filter((w) => !heldBy(w)).length;
    emit();
  };
  const setOnline = (v: boolean) => {
    if (online === v) return;
    online = v;
    if (!v) filled.clear();
    emit();
    if (v) void drain();
  };

  // ---- libraries and host paths ----------------------------------------------------------------------------------
  let libs: SharedLibrary[] = [];
  const refreshLibs = async () => {
    libs = await deps.libraries();
    hasShared = libs.length > 0;
    return libs;
  };
  const hostPath = (lib: SharedLibrary, rel: string) => `${lib.root.split("/").filter(Boolean).join("/")}/${rel}`;
  const fromHost = (path: string): { lib: SharedLibrary; rel: string } | null => {
    for (const lib of libs) {
      const root = lib.root.split("/").filter(Boolean).join("/");
      if (path.startsWith(root + "/")) return { lib, rel: path.slice(root.length + 1) };
    }
    return null;
  };
  const heldBy = (w: QueuedWrite): ConflictInfo | null => {
    const at = fromHost(w.path);
    return at ? (conflicts.get(keyOf(at.lib.id, at.rel)) ?? null) : null;
  };
  const recordConflict = (lib: SharedLibrary, rel: string, mineRev: string, theirsRev: string, theirsPC?: string) => {
    const k = keyOf(lib.id, rel);
    const old = conflicts.get(k);
    conflicts.set(k, { library: lib.id, path: rel, mineRev: old?.mineRev ?? mineRev, theirsRev, theirsPC: theirsPC ?? index(lib.id).files[rel]?.pc ?? "unknown", detectedAt: old?.detectedAt ?? now().toISOString() });
  };

  // ---- filling the cache -----------------------------------------------------------------------------------------
  const walk = async (store: Store): Promise<Entry[]> => {
    const out: Entry[] = [];
    const go = async (folder: string, depth: number) => {
      if (depth > 32 || out.length > 5000) return;
      for (const e of await store.list(folder)) {
        if (e.unsupported) continue;
        if (e.kind === "dir") {
          if (!/\.assets$/i.test(e.name)) await go(e.path, depth + 1);
        } else if (/\.md$/i.test(e.name)) out.push(e);
      }
    };
    await go("", 0);
    return out;
  };
  const fill = (lib: SharedLibrary): Promise<void> => {
    const running = filling.get(lib.id);
    if (running) return running;
    const run = (async () => {
      try {
        const store = await deps.storeOf(lib.id);
        const entries = await walk(store);
        const ix = index(lib.id);
        const seen = new Set(entries.map((e) => e.path));
        for (const e of entries) {
          if (closed) return;
          if (e.rev && ix.files[e.path]?.rev === e.rev && cacheGet(lib.id, e.path)) continue;
          try {
            const r = await store.read(e.path);
            cachePut(lib.id, e.path, r.bytes, r.rev, r.pc);
          } catch (err) {
            if (isOffline(err)) throw err;
          }
        }
        const queuedPaths = new Set((await queue.list()).map((w) => w.path));
        for (const rel of Object.keys(ix.files)) if (isNote(rel) && !seen.has(rel) && !queuedPaths.has(hostPath(lib, rel))) cacheDrop(lib.id, rel);
        filled.add(lib.id);
      } catch (err) {
        if (isOffline(err)) setOnline(false);
      } finally {
        filling.delete(lib.id);
      }
    })();
    filling.set(lib.id, run);
    return run;
  };
  /** The cache's own change feed per library (independent of the page's): another PC's edit reaches the cache. */
  const ensureFeeds = async () => {
    for (const lib of libs) {
      const f = feeds.get(lib.id);
      if (f && f.root === lib.root) continue;
      f?.w.close();
      const store = await deps.storeOf(lib.id);
      if (closed) return;
      const w = store.watch((e) => void onFeed(lib, e));
      feeds.set(lib.id, { root: lib.root, w });
    }
    for (const [id, f] of feeds) if (!libs.some((l) => l.id === id)) {
      f.w.close();
      feeds.delete(id);
    }
  };
  const onFeed = async (lib: SharedLibrary, e: WatchEvent) => {
    if (closed) return;
    if (e.type === "delete") {
      if (!(await queue.get(hostPath(lib, e.path)))) cacheDrop(lib.id, e.path);
      return;
    }
    if (!isNote(e.path) && !index(lib.id).files[e.path]) return;
    if (e.rev && index(lib.id).files[e.path]?.rev === e.rev) return;
    try {
      const store = await deps.storeOf(lib.id);
      const r = await store.read(e.path);
      if (closed) return;
      cachePut(lib.id, e.path, r.bytes, r.rev, r.pc ?? e.pc);
    } catch (err) {
      if (isOffline(err)) setOnline(false);
    }
  };

  // ---- the drain ---------------------------------------------------------------------------------------------------
  /** The host refused a queued write for good (the note was moved or deleted there): held as a conflict, asked once. */
  const holdMissing = (lib: SharedLibrary, rel: string, w: QueuedWrite) => {
    const k = keyOf(lib.id, rel);
    const old = conflicts.get(k);
    if (!old) unpublished.add(k);
    conflicts.set(k, { library: lib.id, path: rel, mineRev: old?.mineRev ?? w.baseRev, theirsRev: "", theirsPC: "unknown", hostMissing: true, detectedAt: old?.detectedAt ?? now().toISOString() });
  };
  const backoff = (id: string) => {
    const prev = retryAt.get(id);
    const delay = prev ? Math.min(prev.delay * 2, RETRY_MAX_MS) : RETRY_FIRST_MS;
    retryAt.set(id, { at: Date.now() + delay, delay });
  };
  const drain = async (): Promise<void> => {
    if (closed || online !== true) return;
    if (draining) {
      drainAgain = true;
      return;
    }
    draining = true;
    drainAgain = false;
    try {
      await refreshLibs();
      outer: for (const listed of await queue.list()) {
        // One note until it is on the host, held, or left for later. A page write that lands while its PUT is in flight
        // replaces the entry's body: the entry then stays, re-based on the revision the host just accepted, and is sent
        // again (review r1 must-fix 1). A note typed into without a pause goes on in the next drain.
        for (let round = 0; ; round++) {
          if (closed || online !== true) break outer;
          if (round >= 8) {
            drainAgain = true;
            break;
          }
          // Read again right before each send: the body sent is the newest one.
          const w = await queue.get(listed.path);
          if (!w || heldBy(w)) break;
          const at = fromHost(w.path);
          if (!at) break;
          const wait = retryAt.get(w.id);
          if (wait && wait.at > Date.now()) break;
          emit();
          const index = ++steps;
          await deps.onDrainStep?.({ phase: "before-send", index, path: w.path });
          await queue.bumpAttempts(w.id);
          const store = await deps.storeOf(at.lib.id);
          const bytes = enc.encode(w.body);
          let r: WriteResult;
          try {
            r = await store.write(at.rel, bytes, { baseRev: w.baseRev });
          } catch (err) {
            if (isOffline(err)) {
              setOnline(false);
              break outer;
            }
            // (A, Planner choice a) refused for good: a conflict whose host side is missing, shown once. Anything else
            // (a 5xx, a bad reply, a refused token) is transient: it stays queued and is tried again later (A).
            if (err instanceof StoreError && PERMANENT.has(err.code)) holdMissing(at.lib, at.rel, w);
            else backoff(w.id);
            break;
          }
          retryAt.delete(w.id);
          if (r.ok) {
            cachePut(at.lib.id, at.rel, bytes, r.rev, deps.pcName);
            setBase(at.lib.id, at.rel, r.rev, w.body);
            alias(w.path, w.baseRev, r.rev);
            await deps.onDrainStep?.({ phase: "after-accept", index, path: w.path });
            if ((await queue.settle(w.id, w.body, r.rev)) === "kept") continue;
            break;
          }
          // Its own earlier accepted send (a crash between accept and removal) is recognised by content (A).
          let current: { bytes: Uint8Array; rev: string; pc?: string } | null = null;
          try {
            current = await store.read(at.rel);
          } catch (err) {
            if (isOffline(err)) {
              setOnline(false);
              break outer;
            }
          }
          if (current && sameBytes(current.bytes, bytes)) {
            cachePut(at.lib.id, at.rel, current.bytes, current.rev, current.pc);
            setBase(at.lib.id, at.rel, current.rev, w.body);
            alias(w.path, w.baseRev, current.rev);
            if ((await queue.settle(w.id, w.body, current.rev)) === "kept") continue;
            break;
          }
          if (current) cachePut(at.lib.id, at.rel, current.bytes, current.rev, current.pc);
          if (!conflicts.has(keyOf(at.lib.id, at.rel))) unpublished.add(keyOf(at.lib.id, at.rel));
          recordConflict(at.lib, at.rel, w.baseRev, current?.rev ?? r.serverRev, current?.pc ?? r.pc);
          break;
        }
        await recount();
      }
    } finally {
      draining = false;
      unpublished.clear();
      await recount().catch(() => undefined);
      emit();
      if (drainAgain && !closed) void drain();
    }
  };

  // ---- the probe ---------------------------------------------------------------------------------------------------
  let probing = false;
  const tick = async () => {
    if (closed || probing) return;
    probing = true;
    try {
      await refreshLibs();
      if (!hasShared) return emit();
      await ensureFeeds();
      const store = await deps.storeOf(libs[0].id);
      const status = await store.status();
      setOnline(status === "online");
      if (online) {
        for (const lib of libs) if (!filled.has(lib.id)) void fill(lib);
        void drain();
      }
      await recount();
    } catch {
      /* the next tick tries again */
    } finally {
      probing = false;
    }
  };
  const timer = deps.hasHost ? setInterval(() => void tick(), deps.intervalMs) : undefined;
  if (deps.hasHost) void tick();
  else void refreshLibs().then(emit, () => undefined);
  void recount().catch(() => undefined);

  /** A successful call to the host: online, and the queue goes at once. */
  const reached = () => {
    if (online !== true) setOnline(true);
  };
  const failed = (err: unknown) => {
    if (isOffline(err)) setOnline(false);
  };

  // ---- the store the IPC sees ----------------------------------------------------------------------------------------
  const wrap = (lib: SharedLibrary, store: Store): Store => {
    const pass = <T>(fn: () => Promise<T>, refill = true): Promise<T> =>
      fn().then(
        (v) => {
          reached();
          if (refill) {
            filled.delete(lib.id);
            void fill(lib);
          }
          return v;
        },
        (err) => {
          failed(err);
          throw err;
        },
      );
    const facade: Store = {
      ...store,
      async list(folder, opts) {
        try {
          const v = await store.list(folder, opts);
          reached();
          return v;
        } catch (err) {
          if (!isOffline(err)) throw err;
          failed(err);
          return listCache(lib.id, normPath(folder, true));
        }
      },
      async read(path) {
        const rel = normPath(path);
        const q = await queue.get(hostPath(lib, rel));
        if (q) return { bytes: enc.encode(q.body), rev: q.baseRev };
        try {
          const r = await store.read(rel);
          reached();
          cachePut(lib.id, rel, r.bytes, r.rev, r.pc);
          if (isNote(rel)) setBase(lib.id, rel, r.rev, dec.decode(r.bytes));
          return r;
        } catch (err) {
          if (!isOffline(err)) throw err;
          failed(err);
          const c = cacheGet(lib.id, rel);
          if (!c) throw err;
          return c;
        }
      },
      async write(path, bytes, opts) {
        const baseIn = (opts as { baseRev?: unknown } | undefined)?.baseRev;
        if (typeof baseIn !== "string" || baseIn === "") throw new StoreError("invalid", "no revision for this write");
        const rel = normPath(path);
        const hp = hostPath(lib, rel);
        const body = dec.decode(bytes);
        const open = conflicts.get(keyOf(lib.id, rel));
        if (open) {
          // Held by an open conflict: this PC's text is its `mine`, kept durably; nothing goes to the host.
          await queue.add({ path: hp, baseRev: baseIn, body });
          return { ok: false, conflict: true, serverRev: open.theirsRev };
        }
        // A note already queued: the entry's body becomes this text, in one step of the queue (a drain sending it
        // meanwhile keeps the entry when its body changed, must-fix 1). None: the write goes to the host.
        const queued = await queue.replaceBody(hp, body);
        if (queued) {
          await recount();
          void drain();
          return { ok: true, rev: queued.baseRev };
        }
        const al = aliases.get(hp);
        const baseRev = al && al.froms.has(baseIn) && index(lib.id).files[rel]?.rev === al.to ? al.to : baseIn;
        let r: WriteResult;
        try {
          r = await store.write(rel, bytes, { baseRev });
        } catch (err) {
          if (!isOffline(err)) throw err;
          failed(err);
          // Offline: on disk (fsynced) before the reply; the reply's revision is the note's base (provisional, A).
          await queue.add({ path: hp, baseRev, body });
          await recount();
          return { ok: true, rev: baseRev };
        }
        reached();
        if (r.ok) {
          cachePut(lib.id, rel, bytes, r.rev, deps.pcName);
          setBase(lib.id, rel, r.rev, body);
          aliases.delete(hp);
          return r;
        }
        await queue.add({ path: hp, baseRev, body });
        let theirsPC = r.pc;
        try {
          const cur = await store.read(rel);
          if (cur.rev === r.serverRev) {
            cachePut(lib.id, rel, cur.bytes, cur.rev, cur.pc);
            theirsPC ??= cur.pc;
          }
        } catch {
          /* the conflict stands with what the 409 said */
        }
        recordConflict(lib, rel, baseRev, r.serverRev, theirsPC);
        await recount();
        return { ok: false, conflict: true, serverRev: r.serverRev };
      },
      create: (path, bytes) => pass(() => store.create(path, bytes)),
      mkdir: (path) => pass(() => store.mkdir(path), false),
      move: async (path, to) => {
        await busy(lib, normPath(path));
        return pass(() => store.move(path, to));
      },
      rename: async (path, newName) => {
        await busy(lib, normPath(path));
        return pass(() => store.rename(path, newName));
      },
      delete: async (path) => {
        await busy(lib, normPath(path));
        return pass(() => store.delete(path));
      },
      restore: (trashPath) => pass(() => store.restore(trashPath)),
      listTrash: () => pass(() => store.listTrash(), false),
      purge: (trashPath) => pass(() => store.purge(trashPath), false),
      status: () => store.status(),
      watch: (cb) => store.watch(cb),
      close: () => store.close(),
    };
    return facade;
  };
  /** Review r1 should-fix 2 (A: refused, not carried along): the error code is "protected" (ISSUES 55 (12)). */
  const busy = async (lib: SharedLibrary, rel: string) => {
    if (conflicts.has(keyOf(lib.id, rel))) throw new StoreError("protected", `Resolve the conflict first: “${rel}” has an open conflict. Nothing was changed.`);
    if (await queue.get(hostPath(lib, rel))) throw new StoreError("protected", `Still saving: “${rel}” has changes that are not on the Netting host yet. Try again once they are. Nothing was changed.`);
  };
  const listCache = (libId: string, folder: string): Entry[] => {
    const pre = folder ? folder + "/" : "";
    const seen = new Map<string, Entry>();
    for (const [rel, meta] of Object.entries(index(libId).files)) {
      if (!rel.startsWith(pre)) continue;
      const rest = rel.slice(pre.length);
      const name = rest.split("/")[0];
      if (rest.includes("/")) seen.set(name, { name, path: pre + name, kind: "dir" });
      else seen.set(name, { name, path: rel, kind: "file", rev: meta.rev });
    }
    return [...seen.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  };

  // ---- conflicts and their resolution ----------------------------------------------------------------------------
  const libOf = async (id: string): Promise<SharedLibrary> => {
    const lib = (await refreshLibs()).find((l) => l.id === id);
    if (!lib) throw new StoreError("not-found", `library ${id}`);
    return lib;
  };
  const conflictRequest = async (library: string, path: string): Promise<ConflictRequest | null> => {
    const k = keyOf(library, path);
    const c = conflicts.get(k);
    if (!c) return null;
    const lib = await libOf(library);
    const store = await deps.storeOf(lib.id);
    const entry = await queue.get(hostPath(lib, path));
    if (!entry) return null;
    let theirs: { bytes: Uint8Array; rev: string; pc?: string } | null = null;
    if (!c.hostMissing) {
      try {
        theirs = await store.read(path);
        reached();
        cachePut(lib.id, path, theirs.bytes, theirs.rev, theirs.pc);
        if (theirs.rev !== c.theirsRev) recordConflict(lib, path, c.mineRev, theirs.rev, theirs.pc);
      } catch (err) {
        failed(err);
        if (err instanceof StoreError && err.code === "not-found") {
          // Gone on the host since the conflict was found: only a copy can keep this PC's version now.
          conflicts.set(k, { ...c, theirsRev: "", theirsPC: "unknown", hostMissing: true });
        } else theirs = cacheGet(lib.id, path);
      }
    }
    const info = conflicts.get(k)!;
    let taken: string[];
    try {
      taken = (await store.list(dirOf(path))).map((e) => e.path);
    } catch {
      taken = listCache(lib.id, dirOf(path)).map((e) => e.path);
    }
    emit();
    return {
      library,
      libraryName: lib.name,
      path,
      mine: entry.body,
      theirs: info.hostMissing ? null : theirs ? dec.decode(theirs.bytes) : "",
      base: baseText(lib.id, path, info.mineRev),
      baseRev: info.mineRev,
      theirsRev: info.theirsRev,
      theirsPC: info.theirsPC,
      thisPC: deps.pcName,
      suggestedCopyPath: copyPathFor(path, deps.pcName, now(), taken),
    };
  };
  /**
   * A resolution reached the host: the entry goes only if its body is still the one decided on (must-fix 1). If the page
   * wrote meanwhile, that text is kept: after Overwrite (this PC's version won) it is re-based on the revision just
   * written and drained; after a copy or a merge the conflict stays open against the host's new version and is asked again.
   */
  const settle = async (lib: SharedLibrary, path: string, entry: QueuedWrite, after: { rebaseTo: string } | { against: string; pc?: string } | { keep: true }) => {
    const k = keyOf(lib.id, path);
    const out = await queue.settle(entry.id, entry.body, "rebaseTo" in after ? after.rebaseTo : undefined);
    if (out !== "kept") {
      conflicts.delete(k);
      aliases.delete(entry.path);
      retryAt.delete(entry.id);
    } else if ("rebaseTo" in after) {
      conflicts.delete(k);
      aliases.delete(entry.path);
    } else if ("against" in after) {
      const c = conflicts.get(k);
      if (c) recordConflict(lib, path, c.mineRev, after.against, after.pc);
    }
    await recount();
    emit();
    if (out === "kept" && "rebaseTo" in after) void drain();
  };
  const resolve = async (library: string, path: string, r: ConflictResolution): Promise<ResolveResult> => {
    const c = conflicts.get(keyOf(library, path));
    if (!c) throw new StoreError("not-found", path);
    // A copy is a note (should-fix 5), refused before anything happens.
    if (r.choice === "copy" && !/\.md$/i.test(r.copyPath)) throw new StoreError("bad-path", r.copyPath);
    const lib = await libOf(library);
    const store = await deps.storeOf(lib.id);
    const entry = await queue.get(hostPath(lib, path));
    if (!entry) throw new StoreError("not-found", path);
    const stale = (serverRev: string, pc?: string): ResolveResult => {
      recordConflict(lib, path, c.mineRev, serverRev, pc);
      emit();
      return { ok: false, conflict: true, serverRev };
    };
    try {
      if (r.choice === "copy") {
        const copy = normPath(r.copyPath);
        const mine = enc.encode(entry.body);
        const made = await store.create(copy, mine);
        cachePut(lib.id, copy, mine, made.rev, deps.pcName);
        if (c.hostMissing) {
          // The host has no version of the note: it is neither read nor written, and leaves this PC's cache.
          cacheDrop(lib.id, path);
          await settle(lib, path, entry, { keep: true });
          return { ok: true, rev: made.rev, copyPath: copy };
        }
        // The host's version of the note stays; this PC's cache (and tab) for the note become theirs.
        const cur = await store.read(path);
        cachePut(lib.id, path, cur.bytes, cur.rev, cur.pc);
        setBase(lib.id, path, cur.rev, dec.decode(cur.bytes));
        await settle(lib, path, entry, { against: cur.rev, pc: cur.pc });
        return { ok: true, rev: cur.rev, copyPath: copy };
      }
      if (c.hostMissing) throw new StoreError("not-found", "The note was moved or deleted on the Netting host: only Save as a copy keeps this PC's version. Nothing was written.");
      if (r.choice === "merge") {
        const bytes = enc.encode(r.text);
        const w = await store.write(path, bytes, { baseRev: c.theirsRev });
        if (!w.ok) return stale(w.serverRev, w.pc);
        cachePut(lib.id, path, bytes, w.rev, deps.pcName);
        setBase(lib.id, path, w.rev, r.text);
        await settle(lib, path, entry, { against: w.rev, pc: deps.pcName });
        return { ok: true, rev: w.rev };
      }
      // Overwrite replaces the version the window showed (should-fix 3): a newer one is a new conflict, before any write.
      const cur = await store.read(path);
      if (cur.rev !== c.theirsRev) {
        cachePut(lib.id, path, cur.bytes, cur.rev, cur.pc);
        return stale(cur.rev, cur.pc);
      }
      // The host's current version goes to the trash first (a crash between the two loses nothing).
      const taken: string[] = [];
      for (let n = 0; ; n++) {
        const t = trashPathFor(path, now(), taken);
        try {
          await store.create(t, cur.bytes);
          break;
        } catch (err) {
          if (!(err instanceof StoreError && err.code === "exists") || n > 50) throw err;
          taken.push(t);
        }
      }
      const bytes = enc.encode(entry.body);
      const w = await store.write(path, bytes, { baseRev: c.theirsRev });
      if (!w.ok) return stale(w.serverRev, w.pc);
      cachePut(lib.id, path, bytes, w.rev, deps.pcName);
      setBase(lib.id, path, w.rev, entry.body);
      await settle(lib, path, entry, { rebaseTo: w.rev });
      return { ok: true, rev: w.rev };
    } catch (err) {
      failed(err);
      throw err;
    }
  };

  return {
    wrap,
    snapshot,
    subscribe(cb) {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    cachedNotes: (libraryId) => Object.keys(index(libraryId).files).filter(isNote).sort(),
    noteListed(lib, isOnline) {
      if (isOnline) {
        reached();
        if (!filled.has(lib.id)) void fill(lib);
      }
    },
    conflict: conflictRequest,
    resolve,
    async guard(library, path) {
      const lib = (await refreshLibs()).find((l) => l.id === library);
      if (lib) await busy(lib, normPath(path));
    },
    close() {
      closed = true;
      if (timer) clearInterval(timer);
      for (const f of feeds.values()) f.w.close();
      feeds.clear();
      subs.clear();
    },
  };
}
