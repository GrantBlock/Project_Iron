// @vitest-environment node
// T7 acceptance, Node level (Lydia, written before the code): three in-process instances over real HTTP on 127.0.0.1: the Frag host on a
// free port (standing in for 3700, started the way the app starts it: hostBindAddress(), then listen) and two Connected PCs, each with its own
// temp folder (sync cache and outbox) and its own queue. Real timers, default poll interval (DEFAULT_POLL_MS): a thread shared on one PC
// opens on the other within 5 s; with the host stopped both say "waiting for host", a change made meanwhile is queued, the cache opens
// offline (also after an app restart), and after the host is started again on the same port and folder the change arrives within 5 s.
// Pieces and their contracts: host.test.ts, client.test.ts, sync.test.ts. Each instance keeps its own queue (the global queue of index.ts
// is one per process): share() is called, then its queue is moved into the PC's own with drainPending().
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createClient } from "./client";
import { createHostServer, hashPassword, hostBindAddress } from "./hostServer";
import { drainPending, share } from "./index";
import { createSharedStore } from "./store";
import { createFileSyncStore, createSync, DEFAULT_POLL_MS } from "./sync";

const PASSWORD = "bench-password-1";
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
const tmp = () => {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), "frag-multi-")));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
};

async function startHost(root: string, port = 0) {
  const server = createHostServer({ http, crypto, store: createSharedStore({ fs, path, root }), accessHash: hashPassword(PASSWORD, crypto) });
  const bound = await server.listen(port, hostBindAddress(null));
  let open = true;
  const stop = async () => {
    if (open) await server.close();
    open = false;
  };
  cleanups.push(stop);
  return { port: bound, stop };
}

function connectedPc(name: string, port: number, dir: string) {
  const queue: unknown[] = [];
  const sync = createSync({
    client: createClient({ baseUrl: `http://127.0.0.1:${port}`, password: PASSWORD }),
    store: createFileSyncStore({ fs, path, dir }),
    pcName: () => name,
    pending: () => queue.splice(0) as never,
  });
  sync.start();
  cleanups.push(() => sync.stop());
  return {
    name,
    sync,
    /** What Share (and every later change of a Shared thread) does in the app. */
    share: (t: { id: string }) => {
      share(t, { includeShots: false });
      queue.push(...drainPending());
    },
    messagesOf: (id: string) => (sync.threads().find((t) => t.id === id)?.messages ?? []).map((m: { text: string }) => m.text),
  };
}

async function eventually<T>(what: string, fn: () => T | false | undefined, ms = 5000): Promise<number> {
  const t0 = Date.now();
  for (;;) {
    if (fn()) return Date.now() - t0;
    if (Date.now() - t0 > ms) throw new Error(`not within ${ms} ms: ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

const base = { id: "pump-noise", title: "Pump noise", current: null, shots: [] };
const m = (id: string, at: number, text: string, role: "grant" | "frag" = "grant") => ({ id, role, text, at });

describe("three instances: host + two Connected PCs", () => {
  it("polls fast enough for a 5 s change", () => {
    expect(DEFAULT_POLL_MS).toBeLessThanOrEqual(2000);
  });

  it("a thread shared on PC A appears on PC B within 5 s, with its owner and time", async () => {
    const host = await startHost(tmp());
    const a = connectedPc("PC-A", host.port, tmp());
    const b = connectedPc("PC-B", host.port, tmp());
    a.share({ ...base, messages: [m("m1", 1, "Why does the pump hum?")] });
    const took = await eventually("B has the thread", () => b.messagesOf("pump-noise").length === 1);
    expect(took).toBeLessThan(5000);
    expect(b.messagesOf("pump-noise")).toEqual(["Why does the pump hum?"]);
    const onB = b.sync.threads().find((t) => t.id === "pump-noise")!;
    expect(onB).toMatchObject({ scope: "shared", ownerPc: "PC-A" });
    expect(Number.isNaN(Date.parse(onB.updatedAt))).toBe(false);
    expect(b.sync.status().state).toBe("connected");
  });

  it("the host keeps the thread in <save location>/Frag/Shared/<id>/thread.json", async () => {
    const root = tmp();
    const host = await startHost(root);
    const a = connectedPc("PC-A", host.port, tmp());
    a.share({ ...base, messages: [m("m1", 1, "hello")] });
    const file = path.join(root, "Frag", "Shared", "pump-noise", "thread.json");
    await eventually("thread.json on the host", () => fs.existsSync(file));
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toMatchObject({ id: "pump-noise", ownerPc: "PC-A", scope: "shared" });
  });

  it("both PCs add a message to the thread: both messages end up on both PCs (R6)", async () => {
    const host = await startHost(tmp());
    const a = connectedPc("PC-A", host.port, tmp());
    const b = connectedPc("PC-B", host.port, tmp());
    a.share({ ...base, messages: [m("m1", 1, "first")] });
    await eventually("B has m1", () => b.messagesOf("pump-noise").length === 1);
    a.share({ ...base, messages: [m("m1", 1, "first"), m("a2", 2, "A asks")] });
    b.share({ ...base, ownerPc: "PC-A", messages: [m("m1", 1, "first"), m("b2", 3, "B asks")] });
    await eventually("both have three", () => a.messagesOf("pump-noise").length === 3 && b.messagesOf("pump-noise").length === 3);
    expect(a.messagesOf("pump-noise")).toEqual(["first", "A asks", "B asks"]);
    expect(b.messagesOf("pump-noise")).toEqual(["first", "A asks", "B asks"]);
    expect(a.sync.threads().find((t) => t.id === "pump-noise")!.ownerPc).toBe("PC-A");
  });

  it("host stopped: 'waiting for host', the cache opens offline, a change made meanwhile is queued and arrives after the restart", async () => {
    const root = tmp();
    const dirB = tmp();
    const host = await startHost(root);
    const a = connectedPc("PC-A", host.port, tmp());
    const b = connectedPc("PC-B", host.port, dirB);
    a.share({ ...base, messages: [m("m1", 1, "before the outage")] });
    await eventually("B has it", () => b.messagesOf("pump-noise").length === 1);

    await host.stop();
    await eventually("A waits", () => a.sync.status().state === "waiting");
    await eventually("B waits", () => b.sync.status().state === "waiting");
    expect(a.sync.status().detail).toMatch(/waiting for host/);

    // offline: the read cache still opens, also in a new process over B's folder
    expect(b.messagesOf("pump-noise")).toEqual(["before the outage"]);
    const reopened = createSync({ client: createClient({ baseUrl: `http://127.0.0.1:${host.port}`, password: PASSWORD }), store: createFileSyncStore({ fs, path, dir: dirB }), pcName: () => "PC-B" });
    expect(reopened.threads().find((t) => t.id === "pump-noise")!.messages.map((x: { text: string }) => x.text)).toEqual(["before the outage"]);

    // a change made while the host is away is queued, and shows on this PC at once
    a.share({ ...base, messages: [m("m1", 1, "before the outage"), m("a2", 2, "typed during the outage")] });
    await eventually("A shows it queued", () => a.sync.status().queued === 1 && a.messagesOf("pump-noise").length === 2);
    expect(b.messagesOf("pump-noise")).toEqual(["before the outage"]); // B cannot know yet

    // the host is back on the same port and folder
    await startHost(root, host.port);
    const took = await eventually("B receives the change", () => b.messagesOf("pump-noise").length === 2);
    expect(took).toBeLessThan(5000);
    expect(b.messagesOf("pump-noise")).toEqual(["before the outage", "typed during the outage"]);
    await eventually("A is connected with an empty queue", () => a.sync.status().state === "connected" && a.sync.status().queued === 0);
    await eventually("B is connected", () => b.sync.status().state === "connected");
  });

  it("a PC with the wrong access password is refused and gets nothing", async () => {
    const host = await startHost(tmp());
    const a = connectedPc("PC-A", host.port, tmp());
    a.share({ ...base, messages: [m("m1", 1, "secret")] });
    await eventually("A shared", () => a.sync.status().queued === 0 && a.sync.status().state === "connected");
    const intruder = createSync({ client: createClient({ baseUrl: `http://127.0.0.1:${host.port}`, password: "wrong" }), store: createFileSyncStore({ fs, path, dir: tmp() }), pcName: () => "PC-X", pending: () => [] });
    expect((await intruder.syncNow()).state).toBe("refused");
    expect(intruder.threads()).toEqual([]);
  });
});
