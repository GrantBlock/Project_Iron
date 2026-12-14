// T7: a PC's sync with the Frag host (D22, R6, R7). Each round takes the queued Shared changes (default: index.ts
// drainPending, T6) into an outbox kept in the store, pushes them, then pulls the host's threads into the read cache.
// While the host is away the outbox and the cache stay ("waiting for host"); the cache opens offline. Everything is
// passed in (the client, the store, the clock, the timers), so it is tested with fakes.
import { isTmpFile, writeFileAtomic, type AtomicFs } from "./atomic";
import { HostUnreachable, REFUSED_PASSWORD, ScopeHttpError, withoutPictures, type ScopeClient } from "./client";
import { drainPending } from "./index";
import { mergeThreads, type SharedThread } from "./merge";
import { validThreadId } from "./store";

/** How often a round runs (A): under 2 s, so a change crosses two PCs in under 5 s. */
export const DEFAULT_POLL_MS = 500;
/** Review round 1, item 10: after the n-th failure in a row the next network round waits min(MAX_BACKOFF_MS,
 *  poll · 2^(n-1)) (the first failure keeps the normal poll), at least REFUSED_BACKOFF_MS after a refused password; a good
 *  round resets it. Queued changes still move into the outbox on every poll meanwhile. */
export const MAX_BACKOFF_MS = 30_000;
export const REFUSED_BACKOFF_MS = 10_000;

/** A file path as its last part only (review round 1, item 11): no PC's folders ever go to the host. */
export const baseName = (p: string) => p.split(/[\\/]/).pop() ?? "";

export interface SyncStatus {
  state: "idle" | "connected" | "waiting" | "refused";
  queued: number;
  /** ISO time of the last good round. */
  lastSyncAt?: string;
  detail?: string;
}

export interface SyncStore {
  readCache(): SharedThread[];
  writeCache(list: SharedThread[]): void;
  readOutbox(): SharedThread[];
  writeOutbox(list: SharedThread[]): void;
}

export interface SyncDeps {
  client: Pick<ScopeClient, "list" | "push">;
  store: SyncStore;
  pcName: () => string;
  pending?: () => readonly { id: string; scope?: string }[];
  now?: () => number;
  pollMs?: number;
  timers?: { setInterval: (f: () => void, ms: number) => unknown; clearInterval: (h: unknown) => void };
}

export interface Sync {
  start(): void;
  /** Ends the timer; resolves once a round that is running has finished (it writes nothing after stop). */
  stop(): Promise<void>;
  /** A poll now: queued changes go into the outbox, and a network round runs unless it is backing off. */
  nudge(): void;
  syncNow(): Promise<SyncStatus>;
  status(): SyncStatus;
  threads(): SharedThread[];
  discard(id: string): void;
  onChange(listener: () => void): () => void;
}

export const WAITING = "waiting for host";

export function createSync(deps: SyncDeps): Sync {
  const now = deps.now ?? (() => Date.now());
  const pending = deps.pending ?? drainPending;
  const timers = deps.timers ?? { setInterval: (f: () => void, ms: number) => setInterval(f, ms), clearInterval: (h: unknown) => clearInterval(h as ReturnType<typeof setInterval>) };
  const pollMs = deps.pollMs ?? DEFAULT_POLL_MS;
  const listeners = new Set<() => void>();
  const safe = <T>(read: () => T[]): T[] => {
    try {
      const v = read();
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  let status: SyncStatus = { state: "idle", queued: safe(() => deps.store.readOutbox()).length };
  let running: Promise<SyncStatus> | null = null;
  let timer: unknown = null;
  let stopped = false;
  // Ids taken out (discard) while a round may hold them: never written back to the outbox, never pushed.
  const discarded = new Set<string>();
  let failures = 0;
  let nextAt = 0;

  const threads = (): SharedThread[] => {
    const out = new Map<string, SharedThread>();
    for (const t of safe(() => deps.store.readCache())) out.set(t.id, t);
    for (const t of safe(() => deps.store.readOutbox())) out.set(t.id, mergeThreads(out.get(t.id) ?? null, t));
    return [...out.values()];
  };
  const fingerprint = () => JSON.stringify([status.state, status.queued, status.detail ?? "", threads()]);
  const changed = () => {
    for (const l of [...listeners]) {
      try {
        l();
      } catch {
        /* a listener's failure is its own */
      }
    }
  };

  /** One queued change as it goes to the host: stamped, without pictures, file paths as their last part only. */
  const stamp = (item: { id: string; [k: string]: unknown }): SharedThread => {
    const t = withoutPictures({ ...item }) as SharedThread;
    if (Array.isArray(t.shots)) t.shots = t.shots.map((x) => (x && typeof x === "object" && typeof (x as { path?: unknown }).path === "string" ? { ...x, path: baseName((x as { path: string }).path) } : x));
    if (Array.isArray(t.messages)) t.messages = t.messages.map((m) => (m && typeof m.imagePath === "string" ? { ...m, imagePath: baseName(m.imagePath) } : m));
    if (typeof t.ownerPc !== "string" || !t.ownerPc) t.ownerPc = deps.pcName();
    if (typeof t.updatedAt !== "string" || !t.updatedAt) t.updatedAt = new Date(now()).toISOString();
    return t;
  };

  const writeOutbox = (outbox: Map<string, SharedThread>) => deps.store.writeOutbox([...outbox.values()].filter((t) => !discarded.has(t.id)));
  /** The queued changes into the outbox (one per id, the latest wins). Returns the outbox as written. */
  const takePending = (): Map<string, SharedThread> => {
    const outbox = new Map<string, SharedThread>();
    for (const t of safe(() => deps.store.readOutbox())) if (!discarded.has(t.id)) outbox.set(t.id, t);
    let taken: readonly { id: string; scope?: string }[] = [];
    try {
      taken = pending() ?? [];
    } catch {
      taken = [];
    }
    let queuedNew = false;
    for (const item of taken) {
      if (!item || item.scope !== "shared" || !validThreadId(item.id)) continue;
      discarded.delete(item.id); // shared again after a discard
      outbox.delete(item.id); // the latest wins, in the order queued
      outbox.set(item.id, stamp(item as { id: string }));
      queuedNew = true;
    }
    if (queuedNew) writeOutbox(outbox);
    return outbox;
  };

  /** A poll while backing off: only the queue moves into the outbox. */
  const localStep = () => {
    const before = fingerprint();
    const outbox = takePending();
    status = { ...status, queued: outbox.size };
    if (fingerprint() !== before) changed();
  };

  const round = async (): Promise<SyncStatus> => {
    const before = fingerprint();
    const outbox = takePending();
    const outboxBefore = JSON.stringify([...outbox.values()]);

    const cache = new Map<string, SharedThread>();
    for (const t of safe(() => deps.store.readCache())) cache.set(t.id, t);
    const cacheBefore = JSON.stringify([...cache.values()]);
    const pushed = new Map<string, SharedThread>();
    let next: SyncStatus | null = null;
    const fail = (e: unknown): SyncStatus => {
      if (e instanceof ScopeHttpError && e.status === 401) return { state: "refused", queued: 0, detail: REFUSED_PASSWORD };
      const why = e instanceof Error ? e.message : String(e);
      return { state: "waiting", queued: 0, detail: `${WAITING}: ${why} Shared changes are queued on this PC.` };
    };
    for (const t of [...outbox.values()]) {
      if (discarded.has(t.id)) {
        outbox.delete(t.id);
        continue;
      }
      try {
        const merged = await deps.client.push(t);
        if (stopped) return { ...status };
        pushed.set(t.id, merged);
        cache.set(t.id, merged);
        outbox.delete(t.id);
      } catch (e) {
        if (e instanceof ScopeHttpError && (e.status === 400 || e.status === 413)) {
          outbox.delete(t.id); // the host can never accept it
          continue;
        }
        next = fail(e);
        if (e instanceof HostUnreachable || (e instanceof ScopeHttpError && e.status === 401)) break;
      }
    }
    if (!next) {
      try {
        const listed = await deps.client.list();
        if (stopped) return { ...status };
        const fresh = new Map<string, SharedThread>();
        for (const t of Array.isArray(listed) ? listed : []) if (t && validThreadId(t.id)) fresh.set(t.id, t);
        for (const [id, t] of pushed) if (!fresh.has(id)) fresh.set(id, t);
        cache.clear();
        for (const [id, t] of fresh) cache.set(id, t);
      } catch (e) {
        if (stopped) return { ...status };
        next = fail(e);
      }
    }
    if (stopped) return { ...status };
    for (const id of discarded) outbox.delete(id);
    // Written only when they changed (a round every poll must not rewrite the files).
    if (JSON.stringify([...outbox.values()]) !== outboxBefore) writeOutbox(outbox);
    if (JSON.stringify([...cache.values()]) !== cacheBefore) deps.store.writeCache([...cache.values()]);
    status = next
      ? { ...next, queued: outbox.size, ...(status.lastSyncAt ? { lastSyncAt: status.lastSyncAt } : {}) }
      : { state: "connected", queued: outbox.size, lastSyncAt: new Date(now()).toISOString() };
    if (!next) {
      failures = 0;
      nextAt = 0;
    } else {
      failures++;
      const wait = Math.min(MAX_BACKOFF_MS, pollMs * 2 ** (failures - 1));
      nextAt = now() + (next.state === "refused" ? Math.max(REFUSED_BACKOFF_MS, wait) : wait);
    }
    if (fingerprint() !== before) changed();
    return { ...status };
  };

  const syncNow = (): Promise<SyncStatus> => {
    if (running) return running;
    running = round()
      .catch((e: unknown) => {
        status = { state: "waiting", queued: safe(() => deps.store.readOutbox()).length, detail: `${WAITING}: ${e instanceof Error ? e.message : String(e)}` };
        return { ...status };
      })
      .finally(() => {
        running = null;
      });
    return running;
  };

  const tick = () => {
    if (running || stopped) return;
    if (now() < nextAt) localStep();
    else void syncNow();
  };

  return {
    start() {
      if (timer !== null) return;
      stopped = false;
      void syncNow();
      timer = timers.setInterval(tick, pollMs);
    },
    async stop() {
      stopped = true;
      if (timer !== null) timers.clearInterval(timer);
      timer = null;
      await running?.catch(() => undefined);
    },
    nudge: tick,
    syncNow,
    status: () => ({ ...status }),
    threads,
    discard(id) {
      discarded.add(id);
      const list = safe(() => deps.store.readOutbox());
      const left = list.filter((t) => t.id !== id);
      if (left.length === list.length) return;
      deps.store.writeOutbox(left);
      status = { ...status, queued: left.length };
      changed();
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export interface FileSyncStoreDeps {
  fs: AtomicFs & {
    existsSync(p: string): boolean;
    mkdirSync(p: string, options: { recursive: true }): unknown;
    readFileSync(p: string, encoding: "utf8"): string;
    readdirSync(p: string): string[];
    rmSync(p: string, options: { force: true }): void;
  };
  path: { join(...parts: string[]): string };
  dir: string;
}

/** <dir>/cache/<id>.json and <dir>/outbox/<id>.json (2-space JSON); a broken file is skipped. */
export function createFileSyncStore(deps: FileSyncStoreDeps): SyncStore {
  const read = (sub: string): SharedThread[] => {
    const d = deps.path.join(deps.dir, sub);
    let names: string[];
    try {
      if (!deps.fs.existsSync(d)) return [];
      names = deps.fs.readdirSync(d);
    } catch {
      return [];
    }
    const out: SharedThread[] = [];
    for (const n of names) {
      if (isTmpFile(n) || !n.endsWith(".json") || !validThreadId(n.slice(0, -5))) continue;
      try {
        const t = JSON.parse(deps.fs.readFileSync(deps.path.join(d, n), "utf8")) as SharedThread;
        if (t && typeof t === "object" && t.id === n.slice(0, -5) && Array.isArray(t.messages)) out.push(t);
      } catch {
        /* a broken file is skipped */
      }
    }
    return out;
  };
  const write = (sub: string, list: SharedThread[]) => {
    for (const t of list) if (!t || !validThreadId(t.id)) throw new Error(`Frag will not keep a Shared thread with the id "${t?.id}".`);
    const d = deps.path.join(deps.dir, sub);
    deps.fs.mkdirSync(d, { recursive: true });
    const keep = new Set(list.map((t) => `${t.id}.json`));
    for (const t of list) writeFileAtomic(deps.fs, deps.path.join(d, `${t.id}.json`), `${JSON.stringify(t, null, 2)}\n`);
    for (const n of deps.fs.readdirSync(d)) if (n.endsWith(".json") && !keep.has(n)) deps.fs.rmSync(deps.path.join(d, n), { force: true });
  };
  return {
    readCache: () => read("cache"),
    writeCache: (list) => write("cache", list),
    readOutbox: () => read("outbox"),
    writeOutbox: (list) => write("outbox", list),
  };
}
