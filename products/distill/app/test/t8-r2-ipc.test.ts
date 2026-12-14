// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import * as fs from "node:fs";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerIpc } from "../src/native/ipc";
import { startFakeNetting, type FakeNetting } from "./fake-netting";
import { SHARED, SHARED_ROOT, UPDATED_PC2, dec, enc, hostPath, sharedFiles, until, withLine } from "./t8-fixtures";

// T8 round 2 (Lydia, before the code), over `registerIpc` and the fake Netting host as t8-sync-ipc.test.ts: should-fix 2 (transfer, move, rename,
// delete of a note with an open conflict are refused), 3 (Overwrite uses the revision the window showed), 4 (a half-open connection does not stall
// sync: the Shared adapter gives up after 10 s) and 5 (copyPath must end in .md). Contract: test/T8-CONTRACT.md "Round 2".
vi.setConfig({ testTimeout: 40_000 });
type Reply = { ok: boolean; value?: unknown; error?: string };
type Handler = (event: unknown, ...args: unknown[]) => Promise<Reply>;
interface Snapshot { state: string; queued: number; conflicts: { path: string; theirsRev: string }[] }
const APP = "distill://app/";
const A = "Conveyor retrofit.md";
const B = "Pump skid notes.md";
const LOCAL = { id: "lib-local", name: "Home" };
let home: string;
let localRoot: string;
let fake: FakeNetting;
const closers: (() => void)[] = [];

async function boot() {
  const handlers = new Map<string, Handler>();
  const sender = { id: 1, isDestroyed: () => false, send: () => undefined, once: () => undefined };
  const ipc = registerIpc({
    ipcMain: { handle: (c: string, h: Handler) => void handlers.set(c, h) } as never,
    fs,
    settingsDir: home,
    version: "0.1.0",
    isAppUrl: (u) => u.startsWith(APP),
    netting: { url: fake.url, token: fake.token },
    pcName: "pc-1",
    syncIntervalMs: 100,
  } as never);
  closers.push(() => ipc.closeAll());
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!({ senderFrame: { url: APP }, sender }, ...args);
  const ok = async <T>(channel: string, ...args: unknown[]): Promise<T> => {
    const r = await call(channel, ...args);
    if (!r.ok) throw new Error(`${channel}: ${r.error}`);
    return r.value as T;
  };
  return { call, ok };
}
type Boot = Awaited<ReturnType<typeof boot>>;
const snap = (b: Boot) => b.ok<Snapshot>("distill:sync:state");
const read = (b: Boot, rel: string) => b.ok<{ bytes: Uint8Array; rev: string }>("distill:store:read", SHARED.id, rel);
const write = (b: Boot, rel: string, t: string, baseRev: string) => b.ok<{ ok: boolean; rev?: string }>("distill:store:write", SHARED.id, rel, enc(t), { baseRev });
const waitState = (b: Boot, state: string, ms = 10000) => until(async () => ((await snap(b)).state === state ? await snap(b) : null), `state ${state}`, ms);

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "distill-t8-r2-ipc-"));
  localRoot = mkdtempSync(join(tmpdir(), "distill-t8-r2-local-"));
  writeFileSync(
    join(home, "libraries.json"),
    JSON.stringify({
      version: 1,
      libraries: [
        { id: SHARED.id, name: SHARED.name, root: SHARED_ROOT, scope: "shared", isObsidianVault: false },
        { id: LOCAL.id, name: LOCAL.name, root: localRoot, scope: "local", isObsidianVault: false },
      ],
    }),
  );
  fake = await startFakeNetting();
  for (const [p, text] of Object.entries(sharedFiles())) fake.seed(hostPath(p), text, { pc: "pc-3" });
});
afterEach(async () => {
  for (const c of closers.splice(0)) c();
  await fake.stop();
  rmSync(home, { recursive: true, force: true });
  rmSync(localRoot, { recursive: true, force: true });
});

/** pc-1 saved `mine` on a stale revision; pc-2's `theirs` is on the host: an open conflict on A. */
async function conflict() {
  const b = await boot();
  await b.ok("distill:libraries");
  const ra = await read(b, A);
  const base = sharedFiles()[A];
  const theirs = withLine(base, "Reset the side guide", "Reset the side guide to 11-1/2 in.", UPDATED_PC2);
  const theirsRev = fake.externalWrite(hostPath(A), theirs, { pc: "pc-2" });
  await until(() => dec(fake.read(hostPath(A))) === theirs, "host");
  const mine = withLine(base, "Order UHMW", "Order UHMW wear strip, 30 ft. Due Dec 18.");
  await write(b, A, mine, ra.rev);
  await waitState(b, "conflict");
  return { b, theirs, theirsRev, mine };
}

describe("T8 r2 should-fix 2: a note with an open conflict is not moved away (A: refused with a notice)", () => {
  it("move, rename, delete and transfer of the conflicting note are refused ('Resolve the conflict first'), nothing changes; another note moves; the same operations work once it is resolved", async () => {
    const { b, theirs, mine } = await conflict();
    fake.clearWrites();
    const notice = /resolve the conflict first/i;
    const attempts: [string, unknown[]][] = [
      ["distill:store:move", [SHARED.id, A, "Moved/Conveyor retrofit.md"]],
      ["distill:store:rename", [SHARED.id, A, "Renamed.md"]],
      ["distill:store:delete", [SHARED.id, A]],
      ["distill:store:transfer", [SHARED.id, A, LOCAL.id, "Conveyor retrofit.md"]],
    ];
    for (const [channel, args] of attempts) {
      const r = await b.call(channel, ...args);
      expect(r.ok, channel).toBe(false);
      expect(r.error, channel).toMatch(notice);
    }
    expect(fake.writes()).toEqual([]);
    expect(dec(fake.read(hostPath(A)))).toBe(theirs);
    expect(readdirSync(localRoot)).toEqual([]);
    expect((await snap(b)).conflicts).toHaveLength(1);
    expect((await b.ok<{ mine: string }>("distill:sync:conflict", SHARED.id, A)).mine).toBe(mine);
    // A note with no entry is not affected.
    await b.ok("distill:store:rename", SHARED.id, B, "Pump skid notes 2.md");
    expect(fake.read(hostPath("Pump skid notes 2.md"))).not.toBeNull();
    // Resolved: the note can be moved again.
    const d = await b.ok<{ suggestedCopyPath: string }>("distill:sync:conflict", SHARED.id, A);
    await b.ok("distill:sync:resolve", SHARED.id, A, { choice: "copy", copyPath: d.suggestedCopyPath });
    await b.ok("distill:store:rename", SHARED.id, A, "Renamed.md");
    expect(fake.read(hostPath("Renamed.md"))).not.toBeNull();
  });
});

describe("T8 r2 should-fix 3: Overwrite replaces the host version the window showed, not a newer one", () => {
  it("a third write landed after the window opened: Overwrite answers a new conflict, writes nothing (no trash copy either); with the newer version shown it then works", async () => {
    const { b, theirsRev, mine } = await conflict();
    const shown = await b.ok<{ theirsRev: string }>("distill:sync:conflict", SHARED.id, A);
    expect(shown.theirsRev).toBe(theirsRev);
    const newest = "a third PC's text\n";
    const newestRev = fake.externalWrite(hostPath(A), newest, { pc: "pc-3" });
    fake.clearWrites();
    const r = await b.ok<{ ok: boolean; conflict?: boolean; serverRev?: string }>("distill:sync:resolve", SHARED.id, A, { choice: "overwrite" });
    expect(r).toEqual({ ok: false, conflict: true, serverRev: newestRev });
    expect(dec(fake.read(hostPath(A)))).toBe(newest);
    expect(fake.writes().filter((w) => w.status === 200)).toEqual([]);
    expect(fake.list(`${SHARED_ROOT}/.distill/`)).toEqual([]);
    expect((await snap(b)).conflicts).toEqual([expect.objectContaining({ path: A, theirsRev: newestRev })]);
    // The window is asked again; now it shows the newest version and Overwrite replaces that one.
    expect((await b.ok<{ theirs: string }>("distill:sync:conflict", SHARED.id, A)).theirs).toBe(newest);
    expect(await b.ok("distill:sync:resolve", SHARED.id, A, { choice: "overwrite" })).toMatchObject({ ok: true });
    expect(dec(fake.read(hostPath(A)))).toBe(mine);
    const trash = fake.list(`${SHARED_ROOT}/.distill/trash/`);
    expect(trash.map((p) => dec(fake.read(p)))).toEqual([newest]);
  });
});

describe("T8 r2 should-fix 5: copyPath must be a note path (.md), as rename and move", () => {
  for (const copyPath of ["Conveyor retrofit copy.txt", "Conveyor retrofit copy", "copy.md.exe"]) {
    it(`Save as a copy to "${copyPath}" is refused before anything is written; the conflict stays`, async () => {
      const { b, theirs } = await conflict();
      fake.clearWrites();
      const r = await b.call("distill:sync:resolve", SHARED.id, A, { choice: "copy", copyPath });
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/^(bad-path|invalid)/);
      expect(fake.writes()).toEqual([]);
      expect(dec(fake.read(hostPath(A)))).toBe(theirs);
      expect(fake.list(`${SHARED_ROOT}/`).filter((p) => !/\.md$/.test(p))).toEqual([]);
      expect((await snap(b)).conflicts).toHaveLength(1);
    });
  }
});

describe("T8 r2 should-fix 4: a half-open connection does not stall sync", () => {
  it("the host stops answering (sockets open): a page write is queued within ~15 s and reports saved, the state is offline, and when the host answers again the text lands", async () => {
    const b = await boot();
    await b.ok("distill:libraries");
    const ra = await read(b, A);
    fake.setHang(true);
    const text = sharedFiles()[A] + "\nwritten while the host hangs.\n";
    const t0 = Date.now();
    const w = await Promise.race([write(b, A, text, ra.rev), new Promise<"stalled">((r) => setTimeout(() => r("stalled"), 20_000))]);
    expect(w, "the write must not wait for the runtime's own timeout").not.toBe("stalled");
    expect(Date.now() - t0).toBeLessThan(16_000);
    expect(w).toMatchObject({ ok: true });
    expect(existsSync(join(home, "queue"))).toBe(true);
    await waitState(b, "offline", 15_000);
    expect((await snap(b)).queued).toBe(1);
    fake.setHang(false);
    await until(() => dec(fake.read(hostPath(A))) === text, "the queued text on the host", 20_000);
    await waitState(b, "online", 15_000);
  });
});
