// @vitest-environment node
// T7 part B, the Connected PC's sync, queue and read cache (Lydia, written before the code), with fakes only: a fake client, an in-memory
// store, a fixed clock, fake timers. The file store is checked in the last block with a temp folder.
//
// Contract for Hrongar (Coder), packages/scope/sync.ts (Node; everything injected):
//   createSync({ client, store, pcName: () => string, pending?: () => Scoped[], now?: () => number, pollMs?: number, timers?: { setInterval, clearInterval } })
//     client   = client.ts's createClient result (list, push; subscribe is optional and not required here)
//     store    = SyncStore { readCache(): SharedThread[]; writeCache(list): void; readOutbox(): SharedThread[]; writeOutbox(list): void }
//     pending  = where queued Shared changes come from; default drainPending of index.ts (T6). Anything it returns with scope other than
//                "shared" is ignored (a Local thread never goes to a host).
//   Returns { start(); stop(); syncNow(): Promise<SyncStatus>; status(): SyncStatus; threads(): SharedThread[]; discard(id); onChange(l: () => void): () => void }
//   SyncStatus = { state: "idle" | "connected" | "waiting" | "refused"; queued: number; lastSyncAt?: string (ISO of the last good round); detail?: string }
//   syncNow(), one round, never rejects:
//     1. pending() is taken into the outbox (kept in the store, one entry per thread id, the latest wins). Each one is stamped: ownerPc =
//        pcName() when it has none, updatedAt = now() as ISO when it has none (the time of the change). `image` / `dataUrl` are removed.
//     2. every outbox thread is pushed (client.push); the host's merged answer replaces it in the cache; a pushed thread leaves the outbox.
//     3. client.list() replaces the cache with the host's threads (merged with pushed results).
//     State: all good -> "connected", queued = outbox size (0), lastSyncAt = now. HostUnreachable -> "waiting", detail contains "waiting for host",
//     outbox and cache untouched, queued = outbox size, and no list() is tried. ScopeHttpError 401 -> "refused" (outbox kept), detail names the
//     password. A 400 or 413 for one thread drops that thread (it can never be accepted) and goes on; any other error keeps it and counts as "waiting".
//   threads(): the cache with this PC's outbox merged in (mergeThreads), so an edit made while the host is away shows at once.
//   A new createSync over the same store starts with state "idle" but threads() already returns the cache (opens offline).
//   discard(id) removes id from the outbox (Make local / closed tab after the item was taken from the queue).
//   onChange fires after every round that changed the status or the threads, and after discard. start() runs syncNow() at once and then every
//   pollMs (default DEFAULT_POLL_MS, exported, at most 2000 so a change crosses two PCs in under 5 s); a round never starts while one runs; stop() ends the timer.
//   createFileSyncStore({ fs, path, dir }): SyncStore — <dir>/cache/<id>.json and <dir>/outbox/<id>.json, 2-space JSON; a broken file is skipped.
import * as fs from "node:fs";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HostUnreachable, ScopeHttpError } from "./client";
import { createFileSyncStore, createSync, DEFAULT_POLL_MS } from "./sync";
import { drainPending, share } from "./index";

type T = { id: string; title: string; scope: string; ownerPc?: string; updatedAt?: string; current: null; shots: unknown[]; messages: { id: string; role: string; text: string; at: number; image?: string }[]; [k: string]: unknown };
const msg = (id: string, at: number, text = id) => ({ id, role: "grant", text, at });
const thread = (over: Partial<T> = {}): T => ({ id: "t1", title: "Pump", scope: "shared", current: null, shots: [], messages: [msg("m1", 1)], ...over });
const NOW = Date.parse("2026-12-12T12:00:00.000Z");

function memStore(seed: { cache?: T[]; outbox?: T[] } = {}) {
  let cache = [...(seed.cache ?? [])];
  let outbox = [...(seed.outbox ?? [])];
  return {
    readCache: () => structuredClone(cache),
    writeCache: (l: T[]) => void (cache = structuredClone(l)),
    readOutbox: () => structuredClone(outbox),
    writeOutbox: (l: T[]) => void (outbox = structuredClone(l)),
    peek: () => ({ cache, outbox }),
  };
}

/** A fake host: threads kept as the host's merge would (union of messages by id). */
function fakeHost() {
  const threads = new Map<string, T>();
  const state = { mode: "up" as "up" | "away" | "refuse" | "reject400" | "fail500" };
  const pushes: T[] = [];
  const client = {
    list: vi.fn(async () => {
      if (state.mode === "away") throw new HostUnreachable("host away");
      if (state.mode === "refuse") throw new ScopeHttpError(401, "refused");
      return structuredClone([...threads.values()]);
    }),
    push: vi.fn(async (t: T) => {
      if (state.mode === "away") throw new HostUnreachable("host away");
      if (state.mode === "refuse") throw new ScopeHttpError(401, "refused");
      if (state.mode === "reject400") throw new ScopeHttpError(400, "bad");
      if (state.mode === "fail500") throw new ScopeHttpError(500, "boom");
      pushes.push(structuredClone(t));
      const old = threads.get(t.id);
      const ids = new Map([...(old?.messages ?? []), ...t.messages].map((m) => [m.id, m]));
      const merged = { ...t, ownerPc: old?.ownerPc ?? t.ownerPc, messages: [...ids.values()].sort((a, b) => a.at - b.at) };
      threads.set(t.id, merged);
      return structuredClone(merged);
    }),
  };
  return { threads, state, pushes, client };
}

function make(opts: { host?: ReturnType<typeof fakeHost>; store?: ReturnType<typeof memStore>; queue?: T[]; pc?: string } = {}) {
  const host = opts.host ?? fakeHost();
  const store = opts.store ?? memStore();
  const queue = opts.queue ?? [];
  const sync = createSync({ client: host.client as never, store: store as never, pcName: () => opts.pc ?? "PC-A", pending: () => queue.splice(0) as never, now: () => NOW });
  return { host, store, queue, sync };
}

describe("one round", () => {
  it("pushes queued Shared changes, pulls the host's threads into the cache, and is connected", async () => {
    const m = make();
    m.host.threads.set("other", thread({ id: "other", ownerPc: "PC-B", title: "From B" }));
    m.queue.push(thread());
    expect(m.sync.status().state).toBe("idle");
    const st = await m.sync.syncNow();
    expect(st).toMatchObject({ state: "connected", queued: 0, lastSyncAt: "2026-12-12T12:00:00.000Z" });
    expect(m.sync.status()).toEqual(st);
    expect(m.host.pushes.map((p) => p.id)).toEqual(["t1"]);
    expect(m.store.peek().outbox).toEqual([]);
    expect(m.store.peek().cache.map((t) => t.id).sort()).toEqual(["other", "t1"]);
    expect(m.sync.threads().map((t) => t.id).sort()).toEqual(["other", "t1"]);
  });

  it("stamps the owner PC and the change time, keeps ones it already has", async () => {
    const m = make({ pc: "PC-A" });
    m.queue.push(thread({ id: "a" }), thread({ id: "b", ownerPc: "PC-Z", updatedAt: "2026-12-11T08:00:00.000Z" }));
    await m.sync.syncNow();
    const [a, b] = m.host.pushes;
    expect(a).toMatchObject({ ownerPc: "PC-A", updatedAt: "2026-12-12T12:00:00.000Z" });
    expect(b).toMatchObject({ ownerPc: "PC-Z", updatedAt: "2026-12-11T08:00:00.000Z" });
  });

  it("never sends pictures, and never sends a Local thread", async () => {
    const m = make();
    m.queue.push(thread({ messages: [{ ...msg("m1", 1), image: "data:image/png;base64,AAA" }], shots: [{ id: "s", name: "n", path: "/p", takenAt: "t", dataUrl: "data:image/png;base64,BBB" }] }), thread({ id: "loc", scope: "local" }));
    await m.sync.syncNow();
    expect(m.host.pushes.map((p) => p.id)).toEqual(["t1"]);
    expect(JSON.stringify(m.host.pushes)).not.toContain("data:");
  });

  it("two changes of one thread before a send: one push, the latest", async () => {
    const m = make();
    m.host.state.mode = "away";
    m.queue.push(thread({ messages: [msg("m1", 1)] }));
    await m.sync.syncNow();
    m.queue.push(thread({ messages: [msg("m1", 1), msg("m2", 2)] }));
    await m.sync.syncNow();
    expect(m.sync.status().queued).toBe(1);
    m.host.state.mode = "up";
    await m.sync.syncNow();
    expect(m.host.pushes).toHaveLength(1);
    expect(m.host.pushes[0].messages.map((x) => x.id)).toEqual(["m1", "m2"]);
  });

  it("by default the queue is index.ts's drainPending (T6's share())", async () => {
    drainPending();
    const host = fakeHost();
    const sync = createSync({ client: host.client as never, store: memStore() as never, pcName: () => "PC-A", now: () => NOW });
    share({ id: "via-share", title: "S", current: null, shots: [], messages: [msg("m1", 1)] }, { includeShots: false });
    await sync.syncNow();
    expect(host.pushes.map((p) => p.id)).toEqual(["via-share"]);
    expect(host.pushes[0].scope).toBe("shared");
  });
});

describe("the host is away (D22, R7)", () => {
  it("waiting for host: the queue and the cache stay, nothing is lost, no list is tried", async () => {
    const m = make({ store: memStore({ cache: [thread({ id: "old", ownerPc: "PC-B" })] }) });
    m.host.state.mode = "away";
    m.queue.push(thread());
    const st = await m.sync.syncNow();
    expect(st.state).toBe("waiting");
    expect(st.detail).toMatch(/waiting for host/);
    expect(st.queued).toBe(1);
    expect(m.store.peek().outbox.map((t) => t.id)).toEqual(["t1"]);
    expect(m.store.peek().cache.map((t) => t.id)).toEqual(["old"]);
    expect(m.host.client.list).not.toHaveBeenCalled();
  });

  it("the read cache opens offline, and this PC's queued edit shows in it at once", async () => {
    const m = make({ store: memStore({ cache: [thread({ id: "old", ownerPc: "PC-B", messages: [msg("m1", 1)] })] }) });
    m.host.state.mode = "away";
    expect(m.sync.threads().map((t) => t.id)).toEqual(["old"]); // before any round
    m.queue.push(thread({ id: "old", ownerPc: "PC-B", updatedAt: "2026-12-12T11:59:00.000Z", messages: [msg("m1", 1), msg("m2", 2, "typed offline")] }));
    await m.sync.syncNow();
    expect(m.sync.threads().find((t) => t.id === "old")!.messages.map((x) => x.text)).toEqual(["m1", "typed offline"]);
  });

  it("the queue is sent when the host is back, and then the queue is empty", async () => {
    const m = make();
    m.host.state.mode = "away";
    m.queue.push(thread());
    await m.sync.syncNow();
    m.host.state.mode = "up";
    expect(await m.sync.syncNow()).toMatchObject({ state: "connected", queued: 0 });
    expect(m.host.threads.get("t1")!.messages).toHaveLength(1);
    expect(m.store.peek().outbox).toEqual([]);
  });

  it("a restart keeps the queue (it is in the store) and sends it later", async () => {
    const store = memStore();
    const first = make({ store });
    first.host.state.mode = "away";
    first.queue.push(thread());
    await first.sync.syncNow();
    const second = make({ store }); // a new process over the same store, host up
    expect(second.sync.status().queued).toBe(1);
    expect(await second.sync.syncNow()).toMatchObject({ state: "connected", queued: 0 });
    expect(second.host.pushes.map((p) => p.id)).toEqual(["t1"]);
  });

  it("a wrong password is 'refused', not 'waiting'; the queue stays", async () => {
    const m = make();
    m.host.state.mode = "refuse";
    m.queue.push(thread());
    const st = await m.sync.syncNow();
    expect(st.state).toBe("refused");
    expect(st.detail).toMatch(/password/i);
    expect(st.detail ?? "").not.toMatch(/waiting for host/);
    expect(st.queued).toBe(1);
  });

  it("a thread the host rejects (400) is dropped and the rest goes on; a 500 keeps it", async () => {
    const m = make();
    m.host.state.mode = "reject400";
    m.queue.push(thread({ id: "bad" }));
    expect(await m.sync.syncNow()).toMatchObject({ queued: 0 });
    m.host.state.mode = "fail500";
    m.queue.push(thread({ id: "later" }));
    const st = await m.sync.syncNow();
    expect(st.state).toBe("waiting");
    expect(st.queued).toBe(1);
  });
});

describe("discard, onChange, timers", () => {
  it("discard takes a queued thread out of the outbox", async () => {
    const m = make();
    m.host.state.mode = "away";
    m.queue.push(thread());
    await m.sync.syncNow();
    m.sync.discard("t1");
    expect(m.sync.status().queued).toBe(0);
    expect(m.store.peek().outbox).toEqual([]);
    m.host.state.mode = "up";
    await m.sync.syncNow();
    expect(m.host.pushes).toEqual([]);
  });

  it("onChange fires when the status or the threads change, not on a round that changed nothing; the unsubscribe works", async () => {
    const m = make();
    const hits = vi.fn();
    const off = m.sync.onChange(hits);
    await m.sync.syncNow(); // idle -> connected
    expect(hits).toHaveBeenCalledTimes(1);
    await m.sync.syncNow(); // same status, same threads (lastSyncAt aside)
    expect(hits).toHaveBeenCalledTimes(1);
    m.host.state.mode = "away";
    await m.sync.syncNow();
    expect(hits).toHaveBeenCalledTimes(2);
    off();
    m.host.state.mode = "up";
    await m.sync.syncNow();
    expect(hits).toHaveBeenCalledTimes(2);
  });

  it("DEFAULT_POLL_MS is at most 2 s; start() syncs at once and every poll; stop() ends it; rounds never overlap", async () => {
    expect(DEFAULT_POLL_MS).toBeLessThanOrEqual(2000);
    const host = fakeHost();
    let release: (() => void) | undefined;
    let running = 0;
    let maxRunning = 0;
    host.client.list.mockImplementation(async () => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise<void>((r) => (release = r));
      running--;
      return [];
    });
    let tick: (() => void) | undefined;
    const cleared = vi.fn();
    const sync = createSync({
      client: host.client as never,
      store: memStore() as never,
      pcName: () => "PC-A",
      pending: () => [],
      now: () => NOW,
      pollMs: 500,
      timers: { setInterval: ((f: () => void, ms: number) => ((tick = f), expect(ms).toBe(500), 7)) as never, clearInterval: cleared as never },
    });
    sync.start();
    await vi.waitFor(() => expect(host.client.list).toHaveBeenCalledTimes(1)); // at once
    tick!(); // a poll while a round runs
    tick!();
    expect(host.client.list).toHaveBeenCalledTimes(1);
    release!();
    await vi.waitFor(() => expect(running).toBe(0));
    tick!();
    await vi.waitFor(() => expect(host.client.list).toHaveBeenCalledTimes(2));
    release!();
    expect(maxRunning).toBe(1);
    sync.stop();
    expect(cleared).toHaveBeenCalledWith(7);
  });
});

describe("the file store", () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
  const tmp = () => {
    const d = realpathSync(mkdtempSync(path.join(tmpdir(), "frag-sync-")));
    dirs.push(d);
    return d;
  };

  it("keeps the cache and the outbox in files, and a new store over the same folder reads them", () => {
    const dir = tmp();
    const a = createFileSyncStore({ fs, path, dir });
    a.writeCache([thread({ id: "c1" }), thread({ id: "c2" })] as never);
    a.writeOutbox([thread({ id: "o1" })] as never);
    expect(fs.existsSync(path.join(dir, "cache", "c1.json"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "outbox", "o1.json"))).toBe(true);
    const b = createFileSyncStore({ fs, path, dir });
    expect(b.readCache().map((t) => t.id).sort()).toEqual(["c1", "c2"]);
    expect(b.readOutbox().map((t) => t.id)).toEqual(["o1"]);
    b.writeCache([thread({ id: "c2" })] as never); // replaces: c1 is gone
    b.writeOutbox([]);
    expect(fs.existsSync(path.join(dir, "cache", "c1.json"))).toBe(false);
    expect(b.readOutbox()).toEqual([]);
  });

  it("skips a broken file and refuses an id that could leave the folder", () => {
    const dir = tmp();
    const s = createFileSyncStore({ fs, path, dir });
    s.writeCache([thread({ id: "ok" })] as never);
    fs.writeFileSync(path.join(dir, "cache", "broken.json"), "{nope");
    expect(s.readCache().map((t) => t.id)).toEqual(["ok"]);
    expect(() => s.writeCache([thread({ id: "../escape" })] as never)).toThrow();
    expect(fs.existsSync(path.join(dir, "escape.json"))).toBe(false);
  });
});
