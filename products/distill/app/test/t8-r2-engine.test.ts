// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import * as fs from "node:fs";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSyncEngine, type SyncEngine } from "../src/sync/engine";
import { merge3 } from "../src/sync/merge";
import { StoreError, type Entry, type Store, type WriteResult } from "../src/store/types";
import { until } from "./t8-fixtures";

// T8 round 2 (Lydia, before the code): the tests for Farengar's review r1 (reviews/T8-review-r1.md) that are about the sync engine itself:
// must-fix 1 (a page write during a drain is never lost), 2 (a BOM is kept byte for byte), 3 (a queued write the host refuses for another
// reason than 409 is surfaced), should-fix 1 (the merge base survives an index re-read) and 2 (move / rename / delete of a note that has a
// queued write or an open conflict). `createSyncEngine` runs over an in-memory host (this file) so a request can be held in flight and a
// refusal can be scripted; the same behaviour over the fake Netting host is in t8-r2-ipc.test.ts. Contract: test/T8-CONTRACT.md "Round 2".
vi.setConfig({ testTimeout: 20_000 });
const LIB = { id: "lib-shared", name: "Plant", root: "Shared/Plant" };
const A = "Conveyor retrofit.md";
const B = "Pump skid notes.md";
const enc = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(b);
const bom = (s: string) => new Uint8Array([0xef, 0xbb, 0xbf, ...enc(s)]);
const same = (a: Uint8Array | null | undefined, b: Uint8Array) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);
const L = (...l: string[]) => l.join("\n") + "\n";
const T0 = L("# Conveyor retrofit", "", "Pull nameplate data.", "", "Order UHMW wear strip.", "", "Book the install window.", "", "Target speed 38 ft/min.", "", "Guide gap 11-1/4 in.");
const T0B = L("# Pump skid notes", "", "Panel B, 24 V.");

// ---- an in-memory host: the Store contract, with held requests and scripted refusals -----------------------------------
interface Hold { readonly hit: boolean; release(): void }
interface LogEntry { op: string; path: string; ifMatch?: string; status?: number }
function memHost() {
  const files = new Map<string, { bytes: Uint8Array; rev: string; pc?: string }>();
  const log: LogEntry[] = [];
  const holds: { op: string; path: string; when?: () => boolean; hit: boolean; reach: () => void; gate: Promise<void>; release: () => void }[] = [];
  const refusals = new Map<string, StoreError>();
  let n = 0;
  let online = true;
  const down = () => {
    if (!online) throw new StoreError("offline");
  };
  const held = async (op: string, path: string) => {
    const i = holds.findIndex((h) => h.op === op && h.path === path && (!h.when || h.when()));
    if (i < 0) return;
    const [h] = holds.splice(i, 1);
    h.hit = true;
    await h.gate;
  };
  const put = (path: string, bytes: Uint8Array, pc?: string) => {
    const rev = `r${++n}`;
    files.set(path, { bytes: bytes.slice(), rev, ...(pc ? { pc } : {}) });
    return rev;
  };
  const store: Store = {
    async list(folder): Promise<Entry[]> {
      down();
      const pre = folder ? folder + "/" : "";
      const seen = new Map<string, Entry>();
      for (const [k, f] of files) {
        if (!k.startsWith(pre)) continue;
        const rest = k.slice(pre.length);
        const name = rest.split("/")[0];
        seen.set(name, rest.includes("/") ? { name, path: pre + name, kind: "dir" } : { name, path: k, kind: "file", rev: f.rev });
      }
      return [...seen.values()];
    },
    async read(path) {
      down();
      const f = files.get(path);
      log.push({ op: "read", path });
      const snap = f && { bytes: f.bytes.slice(), rev: f.rev, pc: f.pc };
      await held("read", path);
      if (!snap) throw new StoreError("not-found");
      return { bytes: snap.bytes, rev: snap.rev, ...(snap.pc ? { pc: snap.pc } : {}) };
    },
    async create(path, bytes) {
      down();
      if (files.has(path)) throw new StoreError("exists");
      const rev = put(path, bytes, "pc-1");
      log.push({ op: "create", path, status: 200 });
      await held("create", path);
      return { rev };
    },
    async write(path, bytes, opts): Promise<WriteResult> {
      down();
      const ref = refusals.get(path);
      if (ref) {
        log.push({ op: "write", path, ifMatch: opts.baseRev, status: 0 });
        throw ref;
      }
      const cur = files.get(path);
      if (!cur) {
        log.push({ op: "write", path, ifMatch: opts.baseRev, status: 404 });
        throw new StoreError("not-found");
      }
      if (cur.rev !== opts.baseRev) {
        log.push({ op: "write", path, ifMatch: opts.baseRev, status: 409 });
        return { ok: false, conflict: true, serverRev: cur.rev, ...(cur.pc ? { pc: cur.pc } : {}) };
      }
      const rev = put(path, bytes, "pc-1");
      log.push({ op: "write", path, ifMatch: opts.baseRev, status: 200 });
      await held("write", path); // applied; the reply is what is held (a request in flight)
      return { ok: true, rev };
    },
    async mkdir() {
      down();
    },
    async move(path, to) {
      down();
      const f = files.get(path);
      if (!f) throw new StoreError("not-found");
      files.delete(path);
      files.set(to, f);
      log.push({ op: "move", path });
      return { path: to };
    },
    async rename(path, newName) {
      const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
      return store.move(path, folder + newName);
    },
    async delete(path) {
      down();
      if (!files.delete(path)) throw new StoreError("not-found");
      log.push({ op: "delete", path });
      return { trashPath: `.distill/trash/2026-12-14/${path}` };
    },
    async restore(p) {
      return { path: p };
    },
    async listTrash() {
      return [];
    },
    async purge() {
      throw new StoreError("invalid");
    },
    async status() {
      return online ? "online" : "offline";
    },
    watch: () => ({ ready: Promise.resolve(), close: () => undefined }),
    async close() {},
  };
  return {
    store,
    log,
    setOnline(v: boolean) {
      online = v;
    },
    seed: (path: string, content: string | Uint8Array, pc = "pc-3") => put(path, typeof content === "string" ? enc(content) : content, pc),
    externalWrite: (path: string, content: string | Uint8Array, pc = "pc-2") => put(path, typeof content === "string" ? enc(content) : content, pc),
    remove: (path: string) => void files.delete(path),
    has: (path: string) => files.has(path),
    bytes: (path: string) => files.get(path)?.bytes ?? null,
    text: (path: string) => (files.has(path) ? text(files.get(path)!.bytes) : null),
    rev: (path: string) => files.get(path)?.rev ?? null,
    refuse: (path: string, err: StoreError) => void refusals.set(path, err),
    /** Hold the next `op` ("read", "create", "write") on `path` (once): the request is in flight until `release()`. */
    hold(op: "read" | "create" | "write", path: string, when?: () => boolean): Hold {
      let release = () => undefined as void;
      const gate = new Promise<void>((r) => (release = r));
      const h = { op, path, when, hit: false, reach: () => undefined, gate, release };
      holds.push(h);
      return { get hit() { return h.hit; }, release: () => release() };
    },
  };
}
type Host = ReturnType<typeof memHost>;

const dirs: string[] = [];
const engines: SyncEngine[] = [];
afterEach(() => {
  for (const e of engines.splice(0)) e.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function setup(host: Host, intervalMs = 40) {
  const dir = mkdtempSync(join(tmpdir(), "distill-t8-r2-"));
  dirs.push(dir);
  const engine = createSyncEngine({ fs, settingsDir: dir, hasHost: true, pcName: "pc-1", intervalMs, libraries: async () => [LIB], storeOf: async () => host.store });
  engines.push(engine);
  const facade = engine.wrap(LIB, host.store);
  await until(() => engine.snapshot().state === "online", "the engine to see the host", 5000);
  const queueDir = join(dir, "queue");
  const queued = () => (fs.existsSync(queueDir) ? readdirSync(queueDir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(queueDir, f), "utf8")) as { path: string; baseRev: string; body: string }) : []);
  const read = async (rel: string) => {
    const r = await facade.read(rel);
    return { text: text(r.bytes), bytes: r.bytes, rev: r.rev };
  };
  const write = (rel: string, body: string | Uint8Array, baseRev: string) => facade.write(rel, typeof body === "string" ? enc(body) : body, { baseRev });
  const goOffline = async () => {
    host.setOnline(false);
    await until(() => engine.snapshot().state === "offline", "offline", 5000);
  };
  return { engine, facade, queued, read, write, goOffline, dir };
}
type Rig = Awaited<ReturnType<typeof setup>>;
const settled = (r: Rig) => until(() => r.engine.snapshot().state === "online" && r.engine.snapshot().queued === 0 && r.queued().length === 0, "queue drained, state online", 8000);
const quiet = (ms = 300) => new Promise((r) => setTimeout(r, ms)); // proves an absence only

/** Host has A (r1, base T0); pc-2 writes `theirs`; this PC saves `mine` on r1: an open conflict. */
async function openConflict(host: Host, opts: { base?: string | Uint8Array; theirs?: string | Uint8Array; mine?: string | Uint8Array } = {}) {
  host.seed(A, opts.base ?? T0);
  const r = await setup(host);
  const first = await r.read(A);
  const theirs = opts.theirs ?? T0.replace("Target speed 38 ft/min.", "Target speed 36 ft/min.");
  const theirsRev = host.externalWrite(A, theirs);
  const mine = opts.mine ?? T0.replace("Order UHMW wear strip.", "Order UHMW wear strip, 30 ft.");
  const w = await r.write(A, mine, first.rev);
  expect(w).toMatchObject({ ok: false, conflict: true, serverRev: theirsRev });
  await until(() => r.engine.snapshot().state === "conflict", "the conflict", 5000);
  return { ...r, first, theirsRev, mine, theirs };
}

describe("T8 r2 must-fix 1: a page write that arrives while a drain runs is never lost", () => {
  it("two queued notes, the first one's PUT is in flight: a newer page write to the second is sent, not replaced by the old body; host and page end with the newer text, no conflict", async () => {
    const host = memHost();
    host.seed(A, T0);
    host.seed(B, T0B);
    const r = await setup(host);
    const ra = await r.read(A);
    const rb = await r.read(B);
    await r.goOffline();
    const a1 = T0 + "\nA edit.\n";
    const b1 = T0B + "\nB edit one.\n";
    const b2 = T0B + "\nB edit two, newer.\n";
    await r.write(A, a1, ra.rev);
    await r.write(B, b1, rb.rev);
    expect(r.queued()).toHaveLength(2);
    const hold = host.hold("write", A);
    host.setOnline(true);
    await until(() => hold.hit, "the drain's PUT of A to be in flight", 5000);
    expect(await r.write(B, b2, rb.rev)).toMatchObject({ ok: true });
    hold.release();
    await settled(r);
    expect(host.text(A)).toBe(a1);
    expect(host.text(B), "the newer page text is on the host").toBe(b2);
    expect(text((await r.facade.read(B)).bytes), "and a read gives it").toBe(b2);
    expect(r.engine.snapshot().conflicts).toEqual([]);
    expect(host.log.filter((l) => l.op === "write" && l.status === 409)).toEqual([]);
  });

  it("one entry: a page write during its own PUT is kept (re-based on the accepted revision), lands after the first, and the revision the page was given stays good", async () => {
    const host = memHost();
    host.seed(B, T0B);
    const r = await setup(host);
    const rb = await r.read(B);
    await r.goOffline();
    const b1 = T0B + "\nB edit one.\n";
    const b2 = T0B + "\nB edit two, newer.\n";
    await r.write(B, b1, rb.rev);
    const hold = host.hold("write", B);
    host.setOnline(true);
    await until(() => hold.hit, "the drain's PUT of B to be in flight", 5000);
    const w2 = await r.write(B, b2, rb.rev);
    expect(w2).toMatchObject({ ok: true });
    hold.release();
    await settled(r);
    expect(host.text(B)).toBe(b2);
    expect(r.engine.snapshot().conflicts).toEqual([]);
    // The page's next save carries the revision its last write returned: not a conflict.
    const b3 = b2 + "third.\n";
    const w3 = await r.write(B, b3, (w2 as { rev: string }).rev);
    expect(w3).toMatchObject({ ok: true });
    expect(host.text(B)).toBe(b3);
    expect(r.engine.snapshot().conflicts).toEqual([]);
  });

  it("the content-match branch (the host already holds the entry's text, as after a crash): a page write that lands while it is decided is kept and sent, not dropped", async () => {
    const host = memHost();
    host.seed(A, T0);
    const r = await setup(host);
    const ra = await r.read(A);
    await r.goOffline();
    const x1 = T0 + "\nX one.\n";
    const x2 = T0 + "\nX one.\nX two, newer.\n";
    await r.write(A, x1, ra.rev);
    host.externalWrite(A, x1, "pc-1"); // the host holds the entry's bytes already (its own earlier accepted send)
    const hold = host.hold("read", A, () => host.log.some((l) => l.op === "write" && l.status === 409));
    host.setOnline(true);
    await until(() => hold.hit, "the drain's read of the host's version", 5000);
    expect(await r.write(A, x2, ra.rev)).toMatchObject({ ok: true });
    hold.release();
    await settled(r);
    expect(host.text(A), "the newer text").toBe(x2);
    expect(r.engine.snapshot().conflicts).toEqual([]);
  });

  for (const choice of ["copy", "merge", "overwrite"] as const) {
    it(`a page write during a ${choice} resolution is not removed with the entry: afterwards the newer text is on the host or still queued (a conflict), never gone`, async () => {
      const host = memHost();
      const c = await openConflict(host);
      const req = (await c.engine.conflict(LIB.id, A))!;
      const newer = c.mine + "Typed while the resolution was in flight.\n";
      const hold = choice === "copy" ? host.hold("create", req.suggestedCopyPath) : host.hold("write", A);
      const done = c.engine.resolve(LIB.id, A, choice === "copy" ? { choice, copyPath: req.suggestedCopyPath } : choice === "merge" ? { choice, text: "merged by the window\n" } : { choice });
      await until(() => hold.hit, "the resolution's host call to be in flight", 5000);
      await c.write(A, newer, c.first.rev).catch(() => undefined);
      hold.release();
      expect(await done).toMatchObject({ ok: true });
      await quiet();
      const onHost = host.text(A) === newer;
      const stillQueued = c.queued().some((q) => q.body === newer);
      expect(onHost || stillQueued, "the newer text must be on the host or in the queue").toBe(true);
    });
  }
});

describe("T8 r2 must-fix 2: a UTF-8 BOM is kept byte for byte (queue, copy, overwrite, merge texts)", () => {
  const NOTE = L("# Plant note", "", "Order UHMW wear strip.", "", "Target speed 38 ft/min.");
  const MINE = NOTE.replace("Order UHMW wear strip.", "Order UHMW wear strip, 30 ft.");
  const THEIRS = NOTE.replace("Target speed 38 ft/min.", "Target speed 36 ft/min.");

  it("an offline write of a BOM note reads back with its BOM and reaches the host with its BOM", async () => {
    const host = memHost();
    host.seed(A, bom(NOTE));
    const r = await setup(host);
    const ra = await r.read(A);
    expect(same(ra.bytes, bom(NOTE))).toBe(true);
    await r.goOffline();
    await r.write(A, bom(MINE), ra.rev);
    expect(same((await r.facade.read(A)).bytes, bom(MINE)), "the queued text reads back with the BOM").toBe(true);
    host.setOnline(true);
    await settled(r);
    expect(same(host.bytes(A), bom(MINE)), "host bytes EF BB BF + text").toBe(true);
  });

  it("the conflict window's texts keep the BOM: mine, theirs and base each start with U+FEFF", async () => {
    const host = memHost();
    const c = await openConflict(host, { base: bom(NOTE), theirs: bom(THEIRS), mine: bom(MINE) });
    const req = (await c.engine.conflict(LIB.id, A))!;
    for (const [name, t] of [["mine", req.mine], ["theirs", req.theirs], ["base", req.base]] as const) {
      expect(t?.charCodeAt(0), `${name} starts with the BOM`).toBe(0xfeff);
    }
    expect(req.mine).toBe("﻿" + MINE);
    expect(req.base).toBe("﻿" + NOTE);
  });

  it("Save as a copy writes this PC's bytes, BOM included; their version is untouched", async () => {
    const host = memHost();
    const c = await openConflict(host, { base: bom(NOTE), theirs: bom(THEIRS), mine: bom(MINE) });
    const req = (await c.engine.conflict(LIB.id, A))!;
    expect(await c.engine.resolve(LIB.id, A, { choice: "copy", copyPath: req.suggestedCopyPath })).toMatchObject({ ok: true });
    expect(same(host.bytes(req.suggestedCopyPath), bom(MINE))).toBe(true);
    expect(same(host.bytes(A), bom(THEIRS))).toBe(true);
  });

  it("Overwrite writes this PC's bytes, BOM included; the trash copy is their bytes, BOM included", async () => {
    const host = memHost();
    const c = await openConflict(host, { base: bom(NOTE), theirs: bom(THEIRS), mine: bom(MINE) });
    expect(await c.engine.resolve(LIB.id, A, { choice: "overwrite" })).toMatchObject({ ok: true });
    expect(same(host.bytes(A), bom(MINE))).toBe(true);
    const trash = [...["A"]].flatMap(() => [`.distill/trash/${new Date().toISOString().slice(0, 10)}/${A}`, `.distill/trash/${new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)}/${A}`]).find((p) => host.has(p));
    expect(trash, "a trash copy").toBeTruthy();
    expect(same(host.bytes(trash!), bom(THEIRS))).toBe(true);
  });

  it("a merge of the window's texts goes to the host with its BOM", async () => {
    const host = memHost();
    const c = await openConflict(host, { base: bom(NOTE), theirs: bom(THEIRS), mine: bom(MINE) });
    const req = (await c.engine.conflict(LIB.id, A))!;
    const merged = merge3(req.base, req.mine, req.theirs).text();
    expect(merged.charCodeAt(0)).toBe(0xfeff);
    expect(await c.engine.resolve(LIB.id, A, { choice: "merge", text: merged })).toMatchObject({ ok: true });
    expect(same(host.bytes(A), bom(merged.slice(1)))).toBe(true);
    expect(host.text(A)).toBe("﻿" + MINE.replace("Target speed 38 ft/min.", "Target speed 36 ft/min."));
  });
});

describe("T8 r2 must-fix 3: a queued write the host refuses (not a 409) is surfaced, never dropped, never 'Synced' (A: a conflict whose host side is missing)", () => {
  /** A is queued offline; the host then loses it (moved or deleted on pc-2); the host is back. */
  async function refused(err?: StoreError) {
    const host = memHost();
    host.seed(A, T0);
    const r = await setup(host);
    const ra = await r.read(A);
    await r.goOffline();
    const mine = T0.replace("Order UHMW wear strip.", "Order UHMW wear strip, 30 ft.");
    await r.write(A, mine, ra.rev);
    if (err) host.refuse(A, err);
    else host.remove(A);
    host.setOnline(true);
    return { host, r, mine, ra };
  }

  it("404: the snapshot says conflict (not online), lists the note with hostMissing, queued is 0, and the text is still in the queue", async () => {
    const { r, mine } = await refused();
    await until(() => r.engine.snapshot().state === "conflict", "the refusal to show as a conflict", 5000);
    const s = r.engine.snapshot();
    expect(s.queued).toBe(0);
    expect(s.conflicts).toHaveLength(1);
    expect(s.conflicts[0]).toMatchObject({ library: LIB.id, path: A, hostMissing: true });
    expect(r.queued().map((q) => q.body)).toEqual([mine]);
  });

  it("it is asked once, not retried at every tick (no hammering, the attempts do not climb)", async () => {
    const { host, r } = await refused();
    await until(() => r.engine.snapshot().state === "conflict", "the conflict", 5000);
    await quiet(400); // ten probes
    expect(host.log.filter((l) => l.op === "write" && l.path === A && l.status === 404)).toHaveLength(1);
  });

  it("the window's request has theirs: null, this PC's text as mine, a copy name; theirsRev is the empty string", async () => {
    const { r, mine } = await refused();
    await until(() => r.engine.snapshot().state === "conflict", "the conflict", 5000);
    const req = (await r.engine.conflict(LIB.id, A))!;
    expect(req).toMatchObject({ library: LIB.id, path: A, mine, theirs: null, theirsRev: "", thisPC: "pc-1" });
    expect(req.suggestedCopyPath).toMatch(/^Conveyor retrofit \(copy from pc-1 \d{4}-\d\d-\d\d\)\.md$/);
  });

  it("Save as a copy creates the note beside, clears the conflict and the queue; the state is online again; the missing note is not re-created", async () => {
    const { host, r, mine } = await refused();
    await until(() => r.engine.snapshot().state === "conflict", "the conflict", 5000);
    const req = (await r.engine.conflict(LIB.id, A))!;
    expect(await r.engine.resolve(LIB.id, A, { choice: "copy", copyPath: req.suggestedCopyPath })).toMatchObject({ ok: true, copyPath: req.suggestedCopyPath });
    expect(host.text(req.suggestedCopyPath)).toBe(mine);
    expect(host.has(A)).toBe(false);
    await settled(r);
    expect(r.engine.snapshot()).toEqual({ state: "online", queued: 0, conflicts: [] });
  });

  for (const choice of ["merge", "overwrite"] as const) {
    it(`${choice} is refused for a missing host side: nothing is written, the conflict and the text stay`, async () => {
      const { host, r, mine } = await refused();
      await until(() => r.engine.snapshot().state === "conflict", "the conflict", 5000);
      host.log.length = 0;
      await expect(r.engine.resolve(LIB.id, A, choice === "merge" ? { choice, text: "merged\n" } : { choice })).rejects.toBeInstanceOf(StoreError);
      expect(host.log.filter((l) => l.op === "write" || l.op === "create")).toEqual([]);
      expect(host.has(A)).toBe(false);
      expect(r.engine.snapshot().conflicts).toHaveLength(1);
      expect(r.queued().map((q) => q.body)).toEqual([mine]);
    });
  }

  it("a permanent refusal of another kind (400, bad-path) is surfaced the same way: conflict, text kept, not 'online'", async () => {
    const { r, mine } = await refused(new StoreError("bad-path"));
    await until(() => r.engine.snapshot().state === "conflict", "the refusal to show as a conflict", 5000);
    expect(r.engine.snapshot().conflicts).toEqual([expect.objectContaining({ path: A, hostMissing: true })]);
    expect(r.queued().map((q) => q.body)).toEqual([mine]);
  });

  it("the state is never 'online' while the refused text is waiting (every snapshot after the host came back)", async () => {
    const { r } = await refused();
    const seen: string[] = [];
    const off = r.engine.subscribe((s) => seen.push(`${s.state}:${s.queued}:${s.conflicts.length}`));
    await until(() => r.engine.snapshot().state === "conflict", "the conflict", 5000);
    await quiet();
    off();
    expect(seen.filter((x) => x.startsWith("online:"))).toEqual([]);
  });
});

describe("T8 r2 should-fix 1: the merge base is not replaced by an index re-read", () => {
  it("the tab read r1, the index then read r2, the tab's save on r1 gets 409: the window still has the r1 text as base, and the non-overlapping edits are pre-filled", async () => {
    const host = memHost();
    host.seed(A, T0);
    const r = await setup(host);
    const first = await r.read(A); // the tab opens r1
    const theirs = T0.replace("Target speed 38 ft/min.", "Target speed 36 ft/min.");
    const theirsRev = host.externalWrite(A, theirs);
    const index = await r.read(A); // the index (T6) re-reads the note: r2
    expect(index.rev).toBe(theirsRev);
    const mine = T0.replace("Order UHMW wear strip.", "Order UHMW wear strip, 30 ft.");
    expect(await r.write(A, mine, first.rev)).toMatchObject({ ok: false, conflict: true });
    const req = (await r.engine.conflict(LIB.id, A))!;
    expect(req.baseRev).toBe(first.rev);
    expect(req.base, "the text at r1").toBe(T0);
    const m = merge3(req.base, req.mine, req.theirs);
    expect([m.overlaps, m.nonOverlapping]).toEqual([0, 2]);
  });

  it("the same for a queued entry: offline edit on r1, the note then read at r2 (a reconnect refill), the drain's 409: the base is the r1 text", async () => {
    const host = memHost();
    host.seed(A, T0);
    const r = await setup(host);
    const first = await r.read(A);
    await r.goOffline();
    const mine = T0.replace("Order UHMW wear strip.", "Order UHMW wear strip, 30 ft.");
    await r.write(A, mine, first.rev);
    host.externalWrite(A, T0.replace("Target speed 38 ft/min.", "Target speed 36 ft/min."));
    host.setOnline(true);
    await until(() => r.engine.snapshot().state === "conflict", "the conflict", 5000);
    const req = (await r.engine.conflict(LIB.id, A))!;
    expect(req.base).toBe(T0);
  });
});

describe("T8 r2 should-fix 2 (A: refused with a notice): move, rename and delete of a note with a queued write or an open conflict", () => {
  it("open conflict: move, rename and delete are refused with 'Resolve the conflict first'; the host and the text are untouched; another note moves as before", async () => {
    const host = memHost();
    host.seed(B, T0B);
    const c = await openConflict(host);
    host.log.length = 0;
    const refuse = /resolve the conflict/i;
    await expect(c.facade.move(A, "Moved/Conveyor retrofit.md")).rejects.toMatchObject({ message: expect.stringMatching(refuse) });
    await expect(c.facade.rename(A, "Renamed.md")).rejects.toMatchObject({ message: expect.stringMatching(refuse) });
    await expect(c.facade.delete(A)).rejects.toMatchObject({ message: expect.stringMatching(refuse) });
    expect(host.log.filter((l) => ["move", "delete"].includes(l.op))).toEqual([]);
    expect(host.has(A)).toBe(true);
    expect(c.queued().map((q) => q.body)).toEqual([c.mine]);
    expect(c.engine.snapshot().conflicts).toHaveLength(1);
    expect(await c.facade.move(B, "Pump skid notes 2.md")).toEqual({ path: "Pump skid notes 2.md" });
    // Once resolved, the note moves again.
    const req = (await c.engine.conflict(LIB.id, A))!;
    await c.engine.resolve(LIB.id, A, { choice: "copy", copyPath: req.suggestedCopyPath });
    await expect(c.facade.rename(A, "Renamed.md")).resolves.toEqual({ path: "Renamed.md" });
  });

  it("a queued write that is still being sent: move, rename and delete are refused with 'Still saving'; once it is on the host they work", async () => {
    const host = memHost();
    host.seed(A, T0);
    const r = await setup(host);
    const ra = await r.read(A);
    await r.goOffline();
    await r.write(A, T0 + "\nedit.\n", ra.rev);
    const hold = host.hold("write", A);
    host.setOnline(true);
    await until(() => hold.hit, "the PUT in flight", 5000);
    host.log.length = 0;
    const refuse = /still saving/i;
    await expect(r.facade.move(A, "Moved/Conveyor retrofit.md")).rejects.toMatchObject({ message: expect.stringMatching(refuse) });
    await expect(r.facade.rename(A, "Renamed.md")).rejects.toMatchObject({ message: expect.stringMatching(refuse) });
    await expect(r.facade.delete(A)).rejects.toMatchObject({ message: expect.stringMatching(refuse) });
    expect(host.log.filter((l) => ["move", "delete"].includes(l.op))).toEqual([]);
    hold.release();
    await settled(r);
    await expect(r.facade.rename(A, "Renamed.md")).resolves.toEqual({ path: "Renamed.md" });
    expect(host.text("Renamed.md")).toBe(T0 + "\nedit.\n");
  });
});
