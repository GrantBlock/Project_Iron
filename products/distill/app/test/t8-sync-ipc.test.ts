// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import * as fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerIpc } from "../src/native/ipc";
import { startFakeNetting, type FakeNetting } from "./fake-netting";
import { SHARED, SHARED_ROOT, UPDATED_PC2, copyNameRe, dec, enc, hostPath, sharedFiles, todayCandidates, until, withLine } from "./t8-fixtures";

// T8 acceptance (Lydia, before the code): the main process's sync layer, driven through `registerIpc` (as src/native/ipc.test.ts) over the
// real Shared adapter and the fake Netting host: Shared cache, offline queue and its drain, 409 -> conflict, the three resolutions, and a crash
// in the middle of a drain. The Electron spec (e2e-electron/t8-sync.spec.ts) runs the same behaviour in the real app with two PCs.
// Contract: test/T8-CONTRACT.md "Main process: sync". Channels: distill:sync:state | :subscribe | :unsubscribe | :conflict | :resolve.
type Reply = { ok: boolean; value?: unknown; error?: string };
type Handler = (event: unknown, ...args: unknown[]) => Promise<Reply>;
interface Snapshot { state: string; queued: number; conflicts: { library: string; path: string; mineRev: string; theirsRev: string; theirsPC: string; detectedAt: string }[] }
interface Boot { call: (channel: string, ...args: unknown[]) => Promise<Reply>; ok: <T = unknown>(channel: string, ...args: unknown[]) => Promise<T>; close: () => void; sent: unknown[][] }

const APP = "distill://app/";
const A = "Conveyor retrofit.md";
const B = "Pump skid notes.md";
const C = "Line 3 guides.md";
let home: string;
let fake: FakeNetting;
const booted: Boot[] = [];

const queueDir = () => join(home, "queue");
const cacheFile = (rel: string) => join(home, "cache", SHARED.id, rel);
const queued = () => (existsSync(queueDir()) ? readdirSync(queueDir()).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(queueDir(), f), "utf8")) as { id: string; path: string; baseRev: string; body: string; queuedAt: string; attempts: number }) : []);

async function boot(opts: { onDrainStep?: (s: { phase: string; index: number; path: string }) => void | Promise<void> } = {}): Promise<Boot> {
  const handlers = new Map<string, Handler>();
  const sent: unknown[][] = [];
  const sender = { id: 1, isDestroyed: () => false, send: (...a: unknown[]) => void sent.push(a), once: () => undefined };
  const ipc = registerIpc({
    ipcMain: { handle: (c: string, h: Handler) => void handlers.set(c, h) } as never,
    fs,
    settingsDir: home,
    version: "0.1.0",
    isAppUrl: (u) => u.startsWith(APP),
    netting: { url: fake.url, token: fake.token },
    pcName: "pc-1",
    syncIntervalMs: 100,
    onDrainStep: opts.onDrainStep,
  } as never);
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!({ senderFrame: { url: APP }, sender }, ...args);
  const ok = async <T>(channel: string, ...args: unknown[]): Promise<T> => {
    const r = await call(channel, ...args);
    if (!r.ok) throw new Error(`${channel}: ${r.error}`);
    return r.value as T;
  };
  const b: Boot = { call, ok, close: () => ipc.closeAll(), sent };
  booted.push(b);
  return b;
}

const snap = (b: Boot) => b.ok<Snapshot>("distill:sync:state");
const read = (b: Boot, rel: string) => b.ok<{ bytes: Uint8Array; rev: string }>("distill:store:read", SHARED.id, rel);
const write = (b: Boot, rel: string, text: string, baseRev: string) => b.ok<{ ok: boolean; rev?: string; conflict?: boolean; serverRev?: string }>("distill:store:write", SHARED.id, rel, enc(text), { baseRev });
const waitCached = (rel: string, text: string, ms = 8000) => until(() => existsSync(cacheFile(rel)) && readFileSync(cacheFile(rel), "utf8") === text, `cache of ${rel}`, ms);
const waitState = async (b: Boot, state: string, ms = 10000) => until(async () => ((await snap(b)).state === state ? await snap(b) : null), `sync state ${state}`, ms);

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "distill-t8-ipc-"));
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "libraries.json"), JSON.stringify({ version: 1, libraries: [{ id: SHARED.id, name: SHARED.name, root: SHARED_ROOT, scope: "shared", isObsidianVault: false }] }));
  fake = await startFakeNetting();
  for (const [p, text] of Object.entries(sharedFiles())) fake.seed(hostPath(p), text, { pc: "pc-3" });
});
afterEach(async () => {
  // The rule behind the ticket's last bullet, over everything this test did: every PUT carried If-Match (or If-None-Match: *), and the device name.
  const puts = fake.writes().filter((w) => w.method === "PUT");
  for (const w of puts) {
    expect(w.ifMatch !== null || w.ifNoneMatch === "*", `PUT ${w.path} without If-Match`).toBe(true);
    expect(w.pc, `PUT ${w.path} names the device`).toBe("pc-1");
  }
  for (const b of booted.splice(0)) b.close();
  await fake.stop();
  rmSync(home, { recursive: true, force: true });
});

describe("T8 Shared cache", () => {
  it("every Shared note is cached with its rev; reads and the library list then come from the cache while the host is offline", async () => {
    const b = await boot();
    const online = (await b.ok<{ notes: string[]; status: string }[]>("distill:libraries"))[0];
    expect(online).toMatchObject({ status: "online", notes: [C, A, B].sort() });
    for (const [p, text] of Object.entries(sharedFiles())) await waitCached(p, text);
    const revs = Object.fromEntries(Object.keys(sharedFiles()).map((p) => [p, fake.rev(hostPath(p))!]));
    fake.setOffline(true);
    for (const [p, text] of Object.entries(sharedFiles())) {
      const r = await read(b, p);
      expect(dec(r.bytes), `${p} from the cache`).toBe(text);
      expect(r.rev).toBe(revs[p]);
    }
    const off = (await b.ok<{ notes: string[]; status: string; reachable: boolean }[]>("distill:libraries"))[0];
    expect(off).toMatchObject({ status: "offline", reachable: false, notes: [C, A, B].sort() });
    expect(readdirSync(join(home, "cache", SHARED.id)).filter((n) => n.endsWith(".md")).sort()).toEqual([C, A, B].sort());
  });

  it("a note changed by another PC reaches the cache through the change feed within 5 s, and an offline read then returns the new text and rev", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    await waitCached(A, sharedFiles()[A]);
    const t0 = Date.now();
    const next = withLine(sharedFiles()[A], "Order UHMW", "Order UHMW wear strip, 30 ft (pc-2).", UPDATED_PC2);
    const rev = fake.externalWrite(hostPath(A), next, { pc: "pc-2" });
    await waitCached(A, next, 5000);
    expect(Date.now() - t0).toBeLessThanOrEqual(5000);
    fake.setOffline(true);
    const r = await read(b, A);
    expect([dec(r.bytes), r.rev]).toEqual([next, rev]);
  });

  it("a note's .assets file is read from the host on demand and is then readable offline", async () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
    fake.seed(hostPath("Conveyor retrofit.assets/pic.png"), png);
    const b = await boot();
    await b.ok("distill:libraries");
    const online = await read(b, "Conveyor retrofit.assets/pic.png");
    expect(Array.from(online.bytes)).toEqual(Array.from(png));
    fake.setOffline(true);
    const off = await read(b, "Conveyor retrofit.assets/pic.png");
    expect(Array.from(off.bytes)).toEqual(Array.from(png));
    expect(off.rev).toBe(online.rev);
  });
});

describe("T8 offline queue", () => {
  it("a write while the host is down is queued durably before it is reported saved: { ok: true }, a file in queue/ with the base revision and the exact text", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    const { rev } = await read(b, A);
    fake.setOffline(true);
    const text = withLine(sharedFiles()[A], "Order UHMW", "Order UHMW wear strip, 30 ft.\r\nwith a CRLF and ½ in ✓");
    const r = await write(b, A, text, rev);
    expect(r.ok).toBe(true);
    expect(typeof r.rev).toBe("string");
    const q = queued();
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ path: hostPath(A), baseRev: rev, body: text, attempts: expect.any(Number) });
    expect(q[0].queuedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    const s = await waitState(b, "offline");
    expect(s).toMatchObject({ state: "offline", queued: 1, conflicts: [] });
    expect(dec(fake.read(hostPath(A)))).toBe(sharedFiles()[A]);
  });

  it("a read of a note with a queued edit returns the edit, with the revision the write returned; a second write to it replaces the queued body (still one entry, same base)", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    const { rev } = await read(b, A);
    fake.setOffline(true);
    const one = sharedFiles()[A].replace("Book the install window.", "Book the install window Dec 28.");
    const w1 = await write(b, A, one, rev);
    const r1 = await read(b, A);
    expect([dec(r1.bytes), r1.rev]).toEqual([one, w1.rev]);
    const two = one + "\nExtra line.\n";
    const w2 = await write(b, A, two, w1.rev!);
    expect(w2.ok).toBe(true);
    expect(queued()).toHaveLength(1);
    expect(queued()[0]).toMatchObject({ baseRev: rev, body: two });
    expect((await waitState(b, "offline")).queued).toBe(1);
  });

  it("two notes edited offline are two queued writes; they survive a restart of the app (the queue is on disk), still offline, with the edits readable", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    const ra = await read(b, A);
    const rb = await read(b, B);
    fake.setOffline(true);
    const ta = sharedFiles()[A] + "\nA edit.\n";
    const tb = sharedFiles()[B] + "\nB edit.\n";
    await write(b, A, ta, ra.rev);
    await write(b, B, tb, rb.rev);
    expect(queued().map((q) => q.path).sort()).toEqual([hostPath(A), hostPath(B)].sort());
    b.close();
    const again = await boot();
    await again.ok("distill:libraries");
    expect((await waitState(again, "offline"))).toMatchObject({ queued: 2, conflicts: [] });
    expect(dec((await read(again, A)).bytes)).toBe(ta);
    expect(dec((await read(again, B)).bytes)).toBe(tb);
  });

  it("when the host is back the queue drains in order, each write with If-Match: its base revision; both land; the queue is empty; the state is online", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    const ra = await read(b, A);
    const rb = await read(b, B);
    fake.setOffline(true);
    const ta = sharedFiles()[A] + "\nA edit.\n";
    const tb = sharedFiles()[B] + "\nB edit.\n";
    await write(b, B, tb, rb.rev); // B is queued first: the drain keeps that order
    await write(b, A, ta, ra.rev);
    await waitState(b, "offline");
    fake.clearWrites();
    fake.setOffline(false);
    await until(() => dec(fake.read(hostPath(A))) === ta && dec(fake.read(hostPath(B))) === tb, "both queued writes on the host", 15000);
    await waitState(b, "online", 15000);
    expect(queued()).toEqual([]);
    expect(await snap(b)).toEqual({ state: "online", queued: 0, conflicts: [] });
    const puts = fake.writes().filter((w) => w.method === "PUT" && w.status === 200);
    expect(puts.map((w) => [w.path, w.ifMatch])).toEqual([[hostPath(B), rb.rev], [hostPath(A), ra.rev]]);
  });

  it("the revision an offline write returned stays good after the drain: the next write on it is saved, not a conflict (the note keeps being edited)", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    const ra = await read(b, A);
    fake.setOffline(true);
    const t1 = sharedFiles()[A] + "\nfirst.\n";
    const w1 = await write(b, A, t1, ra.rev);
    fake.setOffline(false);
    await until(() => dec(fake.read(hostPath(A))) === t1, "drain", 15000);
    await waitState(b, "online", 15000);
    const t2 = t1 + "second.\n";
    const w2 = await write(b, A, t2, w1.rev!);
    expect(w2).toMatchObject({ ok: true });
    expect(dec(fake.read(hostPath(A)))).toBe(t2);
    expect(w2.rev).toBe(fake.rev(hostPath(A)));
  });

  it("a queued write whose note was changed elsewhere meanwhile is a conflict, never an overwrite; the other queued notes still land", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    const ra = await read(b, A);
    const rb = await read(b, B);
    fake.setOffline(true);
    const mineA = sharedFiles()[A].replace("Order UHMW wear strip, 30 ft.", "Order UHMW wear strip, 30 ft. Due Dec 18.");
    const tb = sharedFiles()[B] + "\nB edit.\n";
    await write(b, A, mineA, ra.rev);
    await write(b, B, tb, rb.rev);
    const theirsA = withLine(sharedFiles()[A], "Reset the side guide", "Reset the side guide to 11-1/2 in.", UPDATED_PC2);
    const theirsRev = fake.externalWrite(hostPath(A), theirsA, { pc: "pc-2" });
    fake.clearWrites();
    fake.setOffline(false);
    const s = await waitState(b, "conflict", 15000);
    expect(s.conflicts).toEqual([expect.objectContaining({ library: SHARED.id, path: A, mineRev: ra.rev, theirsRev, theirsPC: "pc-2" })]);
    expect(s.conflicts[0].detectedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(s.queued).toBe(0);
    await until(() => dec(fake.read(hostPath(B))) === tb, "B landed", 15000);
    expect(dec(fake.read(hostPath(A)))).toBe(theirsA);
    expect(fake.rev(hostPath(A))).toBe(theirsRev);
    expect(fake.writes().filter((w) => w.path === hostPath(A) && w.status === 200)).toEqual([]);
    expect(queued().map((q) => q.path)).toEqual([hostPath(A)]);
    const d = await b.ok<Record<string, unknown>>("distill:sync:conflict", SHARED.id, A);
    expect(d).toMatchObject({ library: SHARED.id, libraryName: SHARED.name, path: A, mine: mineA, theirs: theirsA, base: sharedFiles()[A], baseRev: ra.rev, theirsRev, theirsPC: "pc-2", thisPC: "pc-1" });
    expect(d.suggestedCopyPath).toMatch(copyNameRe("Conveyor retrofit", "pc-1"));
  });

  it("a conflict found at the drain survives a restart (the queued write is still there and is found stale again)", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    const ra = await read(b, A);
    fake.setOffline(true);
    await write(b, A, sharedFiles()[A] + "\nmine.\n", ra.rev);
    fake.externalWrite(hostPath(A), sharedFiles()[A] + "\ntheirs.\n", { pc: "pc-2" });
    fake.setOffline(false);
    await waitState(b, "conflict", 15000);
    b.close();
    const again = await boot();
    await again.ok("distill:libraries");
    expect((await waitState(again, "conflict", 15000)).conflicts).toHaveLength(1);
    expect(queued()).toHaveLength(1);
  });

  it("subscribers get the new state as it changes: offline with 1 queued, then online with none", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    await b.ok("distill:sync:subscribe", "s1");
    const ra = await read(b, A);
    fake.setOffline(true);
    await write(b, A, sharedFiles()[A] + "\nedit.\n", ra.rev);
    await until(() => b.sent.some((m) => m[0] === "distill:sync-event" && m[1] === "s1" && (m[2] as Snapshot).state === "offline" && (m[2] as Snapshot).queued === 1), "an offline, 1 queued event");
    fake.setOffline(false);
    await until(() => (b.sent.at(-1)?.[2] as Snapshot | undefined)?.state === "online" && (b.sent.at(-1)?.[2] as Snapshot).queued === 0, "an online, 0 queued event", 15000);
    await b.ok("distill:sync:unsubscribe", "s1");
  });
});

describe("T8 write while online", () => {
  it("a write with the current revision goes to the host with If-Match and returns the new revision; the cache has the new text", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    const ra = await read(b, A);
    const text = sharedFiles()[A] + "\nonline edit.\n";
    const w = await write(b, A, text, ra.rev);
    expect(w).toMatchObject({ ok: true, rev: fake.rev(hostPath(A)) });
    expect(dec(fake.read(hostPath(A)))).toBe(text);
    expect(fake.writes().filter((x) => x.method === "PUT")).toEqual([expect.objectContaining({ ifMatch: ra.rev, status: 200, pc: "pc-1" })]);
    await waitCached(A, text);
    expect(await snap(b)).toEqual({ state: "online", queued: 0, conflicts: [] });
  });

  it("a stale write is { ok: false, conflict: true, serverRev }: the host keeps their text, the conflict is listed, and the detail has base, mine and theirs", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    const ra = await read(b, A);
    const theirs = withLine(sharedFiles()[A], "Target speed", "Target speed 36 ft/min at the infeed.", UPDATED_PC2);
    const theirsRev = fake.externalWrite(hostPath(A), theirs, { pc: "pc-2" });
    await waitCached(A, theirs); // the cache moved on; the base (the text at ra.rev) must still be known
    const mine = withLine(sharedFiles()[A], "Target speed", "Target speed 42 ft/min at the infeed.");
    const w = await write(b, A, mine, ra.rev);
    expect(w).toEqual({ ok: false, conflict: true, serverRev: theirsRev });
    expect(dec(fake.read(hostPath(A)))).toBe(theirs);
    const s = await waitState(b, "conflict");
    expect(s.conflicts).toEqual([expect.objectContaining({ library: SHARED.id, path: A, mineRev: ra.rev, theirsRev, theirsPC: "pc-2" })]);
    const d = await b.ok<Record<string, unknown>>("distill:sync:conflict", SHARED.id, A);
    expect(d).toMatchObject({ mine, theirs, base: sharedFiles()[A], baseRev: ra.rev, theirsRev, theirsPC: "pc-2", thisPC: "pc-1", path: A, library: SHARED.id });
    expect(await b.ok("distill:sync:conflict", SHARED.id, B)).toBeNull();
  });
});

describe("T8 the three resolutions", () => {
  /** pc-1 saved `mine` on a stale revision; pc-2's `theirs` is on the host; the conflict is open. */
  async function conflict() {
    const b = await boot();
    await b.ok("distill:libraries");
    const ra = await read(b, A);
    const base = sharedFiles()[A];
    const theirs = withLine(withLine(base, "Reset the side guide", "Reset the side guide to 11-1/2 in."), "Target speed", "Target speed 36 ft/min at the infeed.", UPDATED_PC2);
    const theirsRev = fake.externalWrite(hostPath(A), theirs, { pc: "pc-2" });
    await waitCached(A, theirs);
    const mine = withLine(withLine(base, "Order UHMW", "Order UHMW wear strip, 30 ft. Due Dec 18."), "Target speed", "Target speed 42 ft/min at the infeed.");
    await write(b, A, mine, ra.rev);
    await waitState(b, "conflict");
    fake.clearWrites();
    return { b, base, theirs, theirsRev, mine };
  }
  const settled = async (b: Boot) => {
    await waitState(b, "online");
    expect(await snap(b)).toEqual({ state: "online", queued: 0, conflicts: [] });
    expect(queued()).toEqual([]);
  };

  it("Save as a copy: their version stays untouched on the host, this PC's version is saved at the copy path, byte for byte; the conflict and the queue are cleared", async () => {
    const { b, theirs, theirsRev, mine } = await conflict();
    const detail = await b.ok<{ suggestedCopyPath: string }>("distill:sync:conflict", SHARED.id, A);
    const copyPath = detail.suggestedCopyPath;
    expect(copyPath).toMatch(copyNameRe("Conveyor retrofit", "pc-1"));
    expect(todayCandidates().some((d) => copyPath.includes(` ${d})`))).toBe(true);
    const r = await b.ok<{ ok: boolean; copyPath?: string }>("distill:sync:resolve", SHARED.id, A, { choice: "copy", copyPath });
    expect(r).toMatchObject({ ok: true, copyPath });
    expect(dec(fake.read(hostPath(A)))).toBe(theirs);
    expect(fake.rev(hostPath(A))).toBe(theirsRev);
    expect(dec(fake.read(hostPath(copyPath)))).toBe(mine);
    expect(fake.writes().filter((w) => w.path === hostPath(A) && w.status === 200)).toEqual([]);
    await settled(b);
    const now = await read(b, A);
    expect([dec(now.bytes), now.rev]).toEqual([theirs, theirsRev]);
    expect((await b.ok<{ notes: string[] }[]>("distill:libraries"))[0].notes).toContain(copyPath);
  });

  it("Save as a copy onto a name that is taken is refused (exists): nothing is written and the conflict stays open", async () => {
    const { b, theirs, mine } = await conflict();
    fake.seed(hostPath("Taken.md"), "someone else's file", { pc: "pc-3" });
    const r = await b.call("distill:sync:resolve", SHARED.id, A, { choice: "copy", copyPath: "Taken.md" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^exists/);
    expect(dec(fake.read(hostPath("Taken.md")))).toBe("someone else's file");
    expect(dec(fake.read(hostPath(A)))).toBe(theirs);
    expect((await snap(b)).conflicts).toHaveLength(1);
    expect((await b.ok<{ mine: string }>("distill:sync:conflict", SHARED.id, A)).mine).toBe(mine);
  });

  it("Merge: the merged text is written with the CURRENT revision (If-Match: their rev) and nothing else; the cache has it; conflict and queue cleared", async () => {
    const { b, base, theirs, theirsRev, mine } = await conflict();
    const text = "merged by the window\n";
    const r = await b.ok<{ ok: boolean; rev: string }>("distill:sync:resolve", SHARED.id, A, { choice: "merge", text });
    expect(r.ok).toBe(true);
    expect(dec(fake.read(hostPath(A)))).toBe(text);
    expect(r.rev).toBe(fake.rev(hostPath(A)));
    expect(fake.writes().filter((w) => w.method === "PUT")).toEqual([expect.objectContaining({ path: hostPath(A), ifMatch: theirsRev, status: 200 })]);
    await settled(b);
    const now = await read(b, A);
    expect([dec(now.bytes), now.rev]).toEqual([text, r.rev]);
    expect([base, theirs, mine].includes(text)).toBe(false);
  });

  it("Merge when the note changed again meanwhile: { ok: false, conflict: true }, nothing overwritten, the conflict is replaced by one against the newest version", async () => {
    const { b } = await conflict();
    const newest = "yet another PC's text\n";
    const newestRev = fake.externalWrite(hostPath(A), newest, { pc: "pc-3" });
    const r = await b.ok<{ ok: boolean; conflict?: boolean; serverRev?: string }>("distill:sync:resolve", SHARED.id, A, { choice: "merge", text: "merged\n" });
    expect(r).toMatchObject({ ok: false, conflict: true, serverRev: newestRev });
    expect(dec(fake.read(hostPath(A)))).toBe(newest);
    const s = await snap(b);
    expect(s.conflicts).toEqual([expect.objectContaining({ path: A, theirsRev: newestRev, theirsPC: "pc-3" })]);
  });

  it("Overwrite: their version is put in .distill/trash/<date>/ first (byte for byte), then this PC's text is written with If-Match: their rev; conflict and queue cleared", async () => {
    const { b, theirs, theirsRev, mine } = await conflict();
    const r = await b.ok<{ ok: boolean; rev: string }>("distill:sync:resolve", SHARED.id, A, { choice: "overwrite" });
    expect(r.ok).toBe(true);
    expect(dec(fake.read(hostPath(A)))).toBe(mine);
    expect(r.rev).toBe(fake.rev(hostPath(A)));
    const trash = fake.list(`${SHARED_ROOT}/.distill/trash/`);
    expect(trash).toHaveLength(1);
    expect(trash[0]).toMatch(new RegExp(`^${SHARED_ROOT}/\\.distill/trash/\\d{4}-\\d\\d-\\d\\d/Conveyor retrofit\\.md$`));
    expect(dec(fake.read(trash[0]))).toBe(theirs);
    const puts = fake.writes().filter((w) => w.method === "PUT" && w.status === 200);
    expect(puts.map((w) => w.path)).toEqual([trash[0], hostPath(A)]); // the trash copy first: a crash between the two loses nothing
    expect(puts[1].ifMatch).toBe(theirsRev);
    await settled(b);
    expect(dec((await read(b, A)).bytes)).toBe(mine);
  });

  it("a second overwrite of the same note the same day numbers the trash copy; the first stays", async () => {
    const first = await conflict();
    await first.b.ok("distill:sync:resolve", SHARED.id, A, { choice: "overwrite" });
    await settled(first.b);
    const ra = await read(first.b, A);
    const theirs2 = "second theirs\n";
    fake.externalWrite(hostPath(A), theirs2, { pc: "pc-2" });
    await waitCached(A, theirs2);
    await write(first.b, A, "second mine\n", ra.rev);
    await waitState(first.b, "conflict");
    await first.b.ok("distill:sync:resolve", SHARED.id, A, { choice: "overwrite" });
    const trash = fake.list(`${SHARED_ROOT}/.distill/trash/`);
    expect(trash).toHaveLength(2);
    expect(trash.map((p) => dec(fake.read(p))).sort()).toEqual([first.theirs, theirs2].sort());
    expect(trash.some((p) => /Conveyor retrofit 2\.md$/.test(p))).toBe(true);
  });

  it("a conflict found at the drain is resolved the same way and removes the queued write", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    const ra = await read(b, A);
    fake.setOffline(true);
    const mine = sharedFiles()[A] + "\nmine.\n";
    await write(b, A, mine, ra.rev);
    const theirs = sharedFiles()[A] + "\ntheirs.\n";
    fake.externalWrite(hostPath(A), theirs, { pc: "pc-2" });
    fake.setOffline(false);
    await waitState(b, "conflict", 15000);
    const r = await b.ok<{ ok: boolean }>("distill:sync:resolve", SHARED.id, A, { choice: "overwrite" });
    expect(r.ok).toBe(true);
    expect(dec(fake.read(hostPath(A)))).toBe(mine);
    await settled(b);
  });

  it("resolve for a note with no open conflict is refused (not-found); a resolution of the wrong shape is refused (invalid) before anything happens", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    const nf = await b.call("distill:sync:resolve", SHARED.id, A, { choice: "overwrite" });
    expect(nf).toMatchObject({ ok: false });
    expect(nf.error).toMatch(/^not-found/);
    const bad = await b.call("distill:sync:resolve", SHARED.id, A, { choice: "merge" });
    expect(bad.error).toMatch(/^invalid/);
    expect(fake.writes()).toEqual([]);
  });
});

describe("T8 a crash in the middle of a drain loses nothing and duplicates nothing", () => {
  /** A queue of two notes; the first instance is "killed" (its hook never returns; it is abandoned) at the given drain step; a second one starts over the same folders. */
  async function crashAt(phase: "before-send" | "after-accept", index: number) {
    const first = await boot();
    await first.ok("distill:libraries");
    const ra = await read(first, A);
    const rb = await read(first, B);
    fake.setOffline(true);
    const ta = sharedFiles()[A] + "\nA edit.\n";
    const tb = sharedFiles()[B] + "\nB edit.\n";
    await write(first, A, ta, ra.rev);
    await write(first, B, tb, rb.rev);
    await waitState(first, "offline");
    first.close();
    let hit = false;
    const killed = await boot({
      onDrainStep: (s) => (s.phase === phase && s.index === index ? ((hit = true), new Promise<void>(() => undefined)) : undefined),
    });
    await killed.ok("distill:libraries");
    fake.clearWrites();
    fake.setOffline(false);
    await until(() => hit, `the drain to reach ${phase} #${index}`, 15000);
    // The process is gone: nothing of `killed` runs again. The next start is a new instance over the same userData.
    const restarted = await boot();
    await restarted.ok("distill:libraries");
    await until(() => dec(fake.read(hostPath(A))) === ta && dec(fake.read(hostPath(B))) === tb, "both writes on the host after the restart", 15000);
    await waitState(restarted, "online", 15000);
    return { restarted, ta, tb, ra, rb };
  }
  const settledHost = (extra: string[] = []) => {
    expect(queued()).toEqual([]);
    expect(fake.list(`${SHARED_ROOT}/`)).toEqual([...Object.keys(sharedFiles()).map(hostPath), ...extra].sort());
  };

  it("killed after the host accepted the first write and before its queue entry was removed: after the restart it lands once, no conflict with itself, no copy, no duplicate", async () => {
    const { restarted, ra } = await crashAt("after-accept", 1);
    expect(await snap(restarted)).toEqual({ state: "online", queued: 0, conflicts: [] });
    settledHost();
    const accepted = fake.writes().filter((w) => w.method === "PUT" && w.status === 200);
    expect(accepted.filter((w) => w.path === hostPath(A))).toHaveLength(1);
    expect(accepted.filter((w) => w.path === hostPath(B))).toHaveLength(1);
    expect(accepted.find((w) => w.path === hostPath(A))!.ifMatch).toBe(ra.rev);
    expect(fake.list(`${SHARED_ROOT}/`).filter((p) => /copy from|\.distill/.test(p))).toEqual([]);
  });

  it("killed before the second write was sent: the first is not sent again, the second lands after the restart; each note is written exactly once", async () => {
    const { restarted, rb } = await crashAt("before-send", 2);
    expect(await snap(restarted)).toEqual({ state: "online", queued: 0, conflicts: [] });
    settledHost();
    const accepted = fake.writes().filter((w) => w.method === "PUT" && w.status === 200);
    expect(accepted.map((w) => w.path)).toEqual([hostPath(A), hostPath(B)]);
    expect(accepted[1].ifMatch).toBe(rb.rev);
  });

  it("killed before the first write was sent: nothing was lost, both land after the restart in the order they were queued", async () => {
    const { restarted } = await crashAt("before-send", 1);
    settledHost();
    expect(fake.writes().filter((w) => w.method === "PUT" && w.status === 200).map((w) => w.path)).toEqual([hostPath(A), hostPath(B)]);
    expect((await snap(restarted)).conflicts).toEqual([]);
  });
});
