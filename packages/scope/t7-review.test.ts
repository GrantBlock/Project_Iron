// @vitest-environment node
// T7 review round 1 (Hrongar, Farengar's items 4-7, 10, 11, 14): the host's password format, Host-header allowlist, wrong-
// password throttle and streamed body cap; the sync's discard during a round, stop(), backoff, file paths as names only;
// atomic files.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeFileAtomic } from "./atomic";
import { HostUnreachable, ScopeHttpError } from "./client";
import { createHostServer, FAIL_LIMIT, hashPassword, MAX_BODY, verifyPassword } from "./hostServer";
import { createSharedStore } from "./store";
import { createFileSyncStore, createSync, MAX_BACKOFF_MS, REFUSED_BACKOFF_MS } from "./sync";

const PW = "bench-password-1";
const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
const tmp = () => {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), "frag-review-")));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
async function host() {
  const server = createHostServer({ http, crypto, store: createSharedStore({ fs, path, root: tmp() }), accessHash: hashPassword(PW, crypto) });
  const port = await server.listen(0, "127.0.0.1");
  cleanups.push(() => server.close());
  return port;
}
/** A raw request (fetch cannot set the Host header). */
function raw(port: number, opts: { method?: string; path?: string; headers?: Record<string, string | number>; body?: Buffer | string; chunks?: number }) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; closed: boolean }>((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path ?? "/threads", headers: { "x-frag-key": PW, ...opts.headers } }, (res) => {
      res.resume();
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, closed: res.headers.connection === "close" }));
    });
    req.on("error", reject);
    if (opts.chunks) {
      const chunk = Buffer.alloc(1024 * 1024, 120);
      let i = 0;
      const pump = () => {
        while (i < opts.chunks!) {
          i++;
          if (!req.write(chunk)) return void req.once("drain", pump);
        }
        req.end();
      };
      req.on("error", () => undefined);
      pump();
    } else req.end(opts.body);
  });
}

describe("the access password's hash (item 14)", () => {
  it("records the scrypt cost, and an old hash without it still verifies", () => {
    expect(hashPassword(PW, crypto)).toMatch(/^scrypt\$N=16384,r=8,p=1\$[^$]+\$[^$]+$/);
    const salt = crypto.randomBytes(16);
    const old = `scrypt$${salt.toString("base64")}$${crypto.scryptSync(PW, salt, 32).toString("base64")}`;
    expect(verifyPassword(PW, old, crypto)).toBe(true);
    expect(verifyPassword("other", old, crypto)).toBe(false);
    const greedy = hashPassword(PW, crypto).replace("N=16384", "N=1073741824");
    expect(verifyPassword(PW, greedy, crypto)).toBe(false);
  });
});

describe("the host server (items 6, 7)", () => {
  it("answers 421 to a Host header that is not its own address and port", async () => {
    const port = await host();
    expect((await raw(port, { headers: { host: `127.0.0.1:${port}` } })).status).toBe(200);
    expect((await raw(port, { headers: { host: `localhost:${port}` } })).status).toBe(200);
    for (const h of ["evil.test", `evil.test:${port}`, "127.0.0.1:1"]) expect((await raw(port, { headers: { host: h } })).status).toBe(421);
  });

  it(`after ${FAIL_LIMIT} wrong passwords from one address each further try waits about 1 s`, async () => {
    const port = await host();
    for (let i = 0; i < FAIL_LIMIT; i++) expect((await raw(port, { headers: { "x-frag-key": "wrong" } })).status).toBe(401);
    const t0 = Date.now();
    expect((await raw(port, { headers: { "x-frag-key": "wrong" } })).status).toBe(401);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(900);
    const t1 = Date.now();
    expect((await raw(port, {})).status).toBe(200); // the right one is not delayed... once verified it resets
    expect(Date.now() - t1).toBeLessThan(2500);
  });

  it("a body over the cap is refused while it streams: 413 and the connection closed; a too-large Content-Length too", async () => {
    const port = await host();
    const streamed = await raw(port, { method: "PUT", path: "/threads/t1", headers: { "content-type": "application/json" }, chunks: Math.ceil(MAX_BODY / (1024 * 1024)) + 4 }).catch((e: Error) => ({ status: -1, closed: true, error: e }));
    expect([413, -1]).toContain(streamed.status); // the PC may see the close before it has sent everything
    const declared = await raw(port, { method: "PUT", path: "/threads/t1", headers: { "content-length": MAX_BODY + 1 }, body: "" }).catch(() => ({ status: 413, closed: true }));
    expect(declared.status).toBe(413);
    expect(declared.closed).toBe(true);
  });
});

type T = { id: string; title: string; scope: string; current: null; shots: { id: string; path: string }[]; messages: { id: string; role: string; text: string; at: number; imagePath?: string }[] };
const thread = (over: Partial<T> = {}): T => ({ id: "t1", title: "T", scope: "shared", current: null, shots: [], messages: [{ id: "m1", role: "grant", text: "hi", at: 1 }], ...over });
function mem() {
  let cache: unknown[] = [];
  let outbox: unknown[] = [];
  return {
    readCache: () => structuredClone(cache),
    writeCache: (l: unknown[]) => void (cache = structuredClone(l)),
    readOutbox: () => structuredClone(outbox),
    writeOutbox: vi.fn((l: unknown[]) => void (outbox = structuredClone(l))),
    peek: () => ({ cache, outbox }),
  };
}

describe("the sync (items 3, 4, 10, 11)", () => {
  it("a thread discarded while a round pushes it is not written back to the outbox", async () => {
    let release!: () => void;
    const client = {
      push: vi.fn(async () => {
        await new Promise<void>((r) => (release = r));
        throw new HostUnreachable("away");
      }),
      list: vi.fn(async () => []),
    };
    const store = mem();
    const queue = [thread()];
    const sync = createSync({ client: client as never, store: store as never, pcName: () => "PC", pending: () => queue.splice(0) as never });
    const round = sync.syncNow();
    await vi.waitFor(() => expect(client.push).toHaveBeenCalled());
    sync.discard("t1");
    release();
    await round;
    expect(store.peek().outbox).toEqual([]);
    expect(sync.status().queued).toBe(0);
  });

  it("stop() waits for the running round, which writes nothing after it", async () => {
    let release!: () => void;
    const client = { push: vi.fn(async (t: unknown) => t), list: vi.fn(() => new Promise<never[]>((r) => (release = () => r([])))) };
    const store = mem();
    const sync = createSync({ client: client as never, store: store as never, pcName: () => "PC", pending: () => [] });
    void sync.syncNow();
    await vi.waitFor(() => expect(client.list).toHaveBeenCalled());
    const stopped = sync.stop();
    let done = false;
    void stopped.then(() => (done = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(done).toBe(false);
    const writes = store.writeOutbox.mock.calls.length;
    release();
    await stopped;
    expect(store.writeOutbox.mock.calls.length).toBe(writes);
    expect(sync.status().state).toBe("idle");
  });

  it("backs off after failures (min(30 s, poll·2^(n-1))), at least 10 s after a refused password, and resets on success; the queue still moves", async () => {
    let t = 0;
    let tick!: () => void;
    let mode: "away" | "refuse" | "up" = "away";
    const client = {
      push: vi.fn(async (x: unknown) => x),
      list: vi.fn(async () => {
        if (mode === "away") throw new HostUnreachable("away");
        if (mode === "refuse") throw new ScopeHttpError(401, "no");
        return [];
      }),
    };
    const queue: T[] = [];
    const sync = createSync({ client: client as never, store: mem() as never, pcName: () => "PC", pending: () => queue.splice(0) as never, now: () => t, pollMs: 500, timers: { setInterval: ((f: () => void) => ((tick = f), 1)) as never, clearInterval: () => undefined } });
    const calls = () => client.list.mock.calls.length;
    const settle = () => vi.waitFor(() => expect(sync.status().state).not.toBe("idle"));
    const idle = () => new Promise((r) => setTimeout(r, 10)); // the round that just ran has finished
    sync.start();
    await settle();
    expect(calls()).toBe(1); // failure 1: next after 500 ms
    await idle();
    t = 400;
    tick();
    expect(calls()).toBe(1);
    t = 500;
    tick();
    await vi.waitFor(() => expect(calls()).toBe(2)); // failure 2: next after 1000 ms
    await idle();
    t = 1400;
    queue.push(thread({ id: "q1" }));
    tick();
    await new Promise((r) => setTimeout(r, 10));
    expect(calls()).toBe(2);
    expect(sync.status().queued).toBe(1); // moved into the outbox meanwhile
    for (let i = 0; i < 12; i++) {
      t += MAX_BACKOFF_MS;
      tick();
      await vi.waitFor(() => expect(calls()).toBe(3 + i));
      await idle();
    }
    // never more than 30 s; then a good round resets it
    mode = "up";
    t += MAX_BACKOFF_MS;
    tick();
    await vi.waitFor(() => expect(sync.status().state).toBe("connected"));
    await idle();
    mode = "refuse";
    t += 500;
    tick();
    await vi.waitFor(() => expect(sync.status().state).toBe("refused"));
    await idle();
    const n = calls();
    mode = "up";
    t += REFUSED_BACKOFF_MS - 1;
    tick();
    await idle();
    expect(calls()).toBe(n); // at least 10 s after a refused password
    t += 1;
    tick();
    await vi.waitFor(() => expect(sync.status().state).toBe("connected"));
    await idle();
    t += 500;
    tick();
    await vi.waitFor(() => expect(calls()).toBe(n + 2)); // reset: the normal poll again
  });

  it("no file path in a push holds a folder: shots[].path and imagePath are names only", async () => {
    const pushes: string[] = [];
    const client = { push: vi.fn(async (x: unknown) => (pushes.push(JSON.stringify(x)), x)), list: vi.fn(async () => []) };
    const queue = [thread({ shots: [{ id: "s", path: "C:\\Users\\g\\AppData\\Roaming\\Frag\\Local\\captures\\a.png" }], messages: [{ id: "m1", role: "grant", text: "q", at: 1, imagePath: "/home/g/.config/Frag/Local/captures/a.png" }] })];
    const sync = createSync({ client: client as never, store: mem() as never, pcName: () => "PC", pending: () => queue.splice(0) as never });
    await sync.syncNow();
    const body = JSON.parse(pushes[0]) as T;
    expect(body.shots[0].path).toBe("a.png");
    expect(body.messages[0].imagePath).toBe("a.png");
  });
});

describe("atomic files (item 5)", () => {
  it("writes through a temp file and a rename; listings skip *.tmp", () => {
    const dir = tmp();
    const calls: string[] = [];
    const spy = { writeFileSync: (p: string, d: string | Uint8Array) => (calls.push(`w ${path.basename(p)}`), fs.writeFileSync(p, d)), renameSync: (a: string, b: string) => (calls.push(`r ${path.basename(b)}`), fs.renameSync(a, b)) };
    writeFileAtomic(spy, path.join(dir, "x.json"), "{}");
    expect(calls[0]).toMatch(/^w x\.json\..+\.tmp$/);
    expect(calls[1]).toBe("r x.json");
    const s = createFileSyncStore({ fs, path, dir });
    s.writeCache([thread({ id: "ok" })] as never);
    fs.writeFileSync(path.join(dir, "cache", "ok.json.abc.tmp"), "{nope");
    expect(s.readCache().map((t) => t.id)).toEqual(["ok"]);
    expect(fs.readdirSync(path.join(dir, "cache")).filter((n) => n.endsWith(".tmp") && !n.includes("abc"))).toEqual([]);
  });
});
