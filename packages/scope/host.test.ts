// @vitest-environment node
// T7 part B, the host (Lydia, written before the code). Frag host mode serves Shared threads from <save location>/Frag/Shared/ over
// REST + Server-Sent Events with an access password (the pattern of Shatter's host, products/shatter/app/src/native/host/ (A)).
//
// Contract for Hrongar (Coder). Node-only files in packages/scope/ (NOT re-exported from index.ts: the renderer imports index.ts and
// it stays free of Node); every Node module is passed in. Port 3700 comes from Settings; the tests use an ephemeral port.
//   merge.ts   mergeThreads(stored | null, incoming): SharedThread
//   store.ts   createSharedStore({ fs, path, root }): { list(): SharedThread[]; get(id): SharedThread | null; put(incoming): SharedThread }
//              root = the save location; a thread lives in <root>/Frag/Shared/<id>/thread.json (2-space JSON). put merges with mergeThreads.
//   hostServer.ts
//     hashPassword(password, crypto): string  "scrypt$<salt>$<hash>" (never contains the password; "" throws) ; verifyPassword(password, hash, crypto): boolean
//     hostBindAddress(tailnetAddress?: string | null): string   the tailnet address when it is one valid non-wildcard IP, else "127.0.0.1"
//     createHostServer({ http, crypto, store, accessHash }): { listen(port, bindAddress): Promise<number>; close(): Promise<void> }
//       listen resolves with the bound port (0 = ephemeral) and REJECTS for a wildcard address (0.0.0.0, ::). close() also ends open
//       /events streams and may be called twice. Every request needs header `x-frag-key: <password>`; missing/wrong -> 401 { error } first.
//         GET  /threads        -> 200 SharedThread[]
//         GET  /threads/:id    -> 200 | 404 (an id that is not 1-64 of A-Z a-z 0-9 _ - is 404/400, never a file outside Shared/)
//         PUT  /threads/:id    body = a SharedThread with the same id and scope "shared" -> 200 the MERGED thread (store.put);
//                                bad JSON, id mismatch, scope not "shared", a message without id/role/text/at -> 400; a body over MAX_BODY -> 413
//         GET  /events         -> 200 text/event-stream; after each accepted PUT: "event: thread-changed\ndata: <thread JSON>\n\n"
//         anything else        -> 404
//   SharedThread = { id, title, scope: "shared", ownerPc, updatedAt (ISO), current: string | null, shots: [], messages: Message[] } (src/native/threads.ts Thread)
//   Merge rules (R6, messages are append-only): union of messages by id, ordered by `at` then id; nothing is ever removed; a message
//   present on both sides comes from the side whose thread `updatedAt` is later (tie: the incoming one); title/current come from the later side too;
//   ownerPc stays the first owner (stored wins; incoming only when nothing is stored); updatedAt = the later of the two.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mergeThreads } from "./merge";
import { createSharedStore } from "./store";
import { createHostServer, hashPassword, hostBindAddress, MAX_BODY, verifyPassword } from "./hostServer";

const PASSWORD = "bench-password-1";
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const msg = (id: string, at: number, text = id, role: "grant" | "frag" = "grant") => ({ id, role, text, at });
const thread = (over: Record<string, unknown> = {}) => ({
  id: "t1",
  title: "Pump noise",
  scope: "shared",
  ownerPc: "PC-A",
  updatedAt: "2026-12-12T10:00:00.000Z",
  current: null,
  shots: [],
  messages: [msg("m1", 1)],
  ...over,
});

describe("mergeThreads (R6)", () => {
  it("a new thread is the incoming one", () => {
    expect(mergeThreads(null, thread())).toEqual(thread());
  });

  it("unions messages by id and orders them by at; nothing is removed", () => {
    const stored = thread({ messages: [msg("m1", 1), msg("m3", 3)] });
    const incoming = thread({ updatedAt: "2026-12-12T10:05:00.000Z", messages: [msg("m2", 2)] });
    const m = mergeThreads(stored, incoming) as ReturnType<typeof thread>;
    expect(m.messages.map((x) => x.id)).toEqual(["m1", "m2", "m3"]);
  });

  it("the same message id: the side with the later updatedAt wins; a tie goes to the incoming one", () => {
    const stored = thread({ updatedAt: "2026-12-12T10:10:00.000Z", messages: [msg("m1", 1, "newer text")] });
    const older = thread({ updatedAt: "2026-12-12T10:00:00.000Z", messages: [msg("m1", 1, "older text")] });
    expect((mergeThreads(stored, older) as ReturnType<typeof thread>).messages[0].text).toBe("newer text");
    const newer = thread({ updatedAt: "2026-12-12T10:20:00.000Z", messages: [msg("m1", 1, "newest text")] });
    expect((mergeThreads(stored, newer) as ReturnType<typeof thread>).messages[0].text).toBe("newest text");
    const tie = thread({ updatedAt: "2026-12-12T10:10:00.000Z", messages: [msg("m1", 1, "tie text")] });
    expect((mergeThreads(stored, tie) as ReturnType<typeof thread>).messages[0].text).toBe("tie text");
  });

  it("an old queued change never removes or rewrites newer messages of other ids; updatedAt is the later one", () => {
    const stored = thread({ updatedAt: "2026-12-12T11:00:00.000Z", title: "Pump noise (renamed)", messages: [msg("m1", 1), msg("m2", 2, "from B")] });
    const late = thread({ updatedAt: "2026-12-12T10:00:00.000Z", title: "Pump noise", messages: [msg("m1", 1)] });
    const m = mergeThreads(stored, late) as ReturnType<typeof thread>;
    expect(m.messages.map((x) => x.text)).toEqual(["m1", "from B"]);
    expect(m.title).toBe("Pump noise (renamed)");
    expect(m.updatedAt).toBe("2026-12-12T11:00:00.000Z");
  });

  it("the owner PC stays the first owner", () => {
    const m = mergeThreads(thread({ ownerPc: "PC-A" }), thread({ ownerPc: "PC-B", updatedAt: "2026-12-12T12:00:00.000Z", messages: [msg("m2", 2)] })) as ReturnType<typeof thread>;
    expect(m.ownerPc).toBe("PC-A");
  });
});

describe("the Shared store (<save location>/Frag/Shared/)", () => {
  const tmp = () => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), "frag-host-")));
    cleanups.push(() => rmSync(root, { recursive: true, force: true }));
    return root;
  };

  it("writes Frag/Shared/<id>/thread.json and reads it back after a new store is made over the same folder", () => {
    const root = tmp();
    const store = createSharedStore({ fs, path, root });
    store.put(thread());
    const file = path.join(root, "Frag", "Shared", "t1", "thread.json");
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toMatchObject({ id: "t1", ownerPc: "PC-A" });
    expect(createSharedStore({ fs, path, root }).get("t1")).toMatchObject({ title: "Pump noise" });
    expect(createSharedStore({ fs, path, root }).list().map((t) => t.id)).toEqual(["t1"]);
    expect(store.get("nope")).toBeNull();
  });

  it("put merges with what is stored", () => {
    const store = createSharedStore({ fs, path, root: tmp() });
    store.put(thread());
    const merged = store.put(thread({ updatedAt: "2026-12-12T10:01:00.000Z", messages: [msg("m2", 2)] }));
    expect(merged.messages.map((m: { id: string }) => m.id)).toEqual(["m1", "m2"]);
    expect(store.get("t1")!.messages).toHaveLength(2);
  });

  it("refuses an id that could leave the Shared folder", () => {
    const root = tmp();
    const store = createSharedStore({ fs, path, root });
    for (const id of ["../x", "a/b", "", "a".repeat(65), "..", "con\0"]) expect(() => store.put(thread({ id }))).toThrow();
    expect(fs.existsSync(path.join(root, "Frag", "x"))).toBe(false);
  });
});

describe("the access password and the bind address", () => {
  it("hashPassword never holds the password; verifyPassword is true only for it", () => {
    const h = hashPassword(PASSWORD, crypto);
    expect(h).toMatch(/^scrypt\$/);
    expect(h).not.toContain(PASSWORD);
    expect(verifyPassword(PASSWORD, h, crypto)).toBe(true);
    expect(verifyPassword("other", h, crypto)).toBe(false);
    expect(verifyPassword(PASSWORD, "garbage", crypto)).toBe(false);
    expect(() => hashPassword("", crypto)).toThrow();
  });

  it("binds 127.0.0.1 unless the tailnet address is one valid, non-wildcard IP", () => {
    for (const none of [undefined, null, "", "0.0.0.0", "::", "::0", "not an ip", "100.64.0.256", "100.64.0", "100.64.0.1/24", "100.64.0.1:3700"]) expect(hostBindAddress(none as string)).toBe("127.0.0.1");
    expect(hostBindAddress("100.101.102.103")).toBe("100.101.102.103");
    expect(hostBindAddress(" 100.64.0.5 ")).toBe("100.64.0.5");
  });
});

async function startHost() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "frag-host-")));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const store = createSharedStore({ fs, path, root });
  const server = createHostServer({ http, crypto, store, accessHash: hashPassword(PASSWORD, crypto) });
  const port = await server.listen(0, "127.0.0.1");
  cleanups.push(() => server.close());
  const base = `http://127.0.0.1:${port}`;
  const call = (route: string, init: RequestInit & { key?: string | null } = {}) => {
    const { key = PASSWORD, headers, ...rest } = init;
    const h = new Headers(headers);
    if (key !== null) h.set("x-frag-key", key);
    if (rest.body) h.set("content-type", "application/json");
    return fetch(`${base}${route}`, { ...rest, headers: h });
  };
  const put = (t: { id: string }, key: string | null = PASSWORD) => call(`/threads/${t.id}`, { method: "PUT", body: JSON.stringify(t), key });
  return { root, store, server, port, base, call, put };
}

describe("the host server", () => {
  it("listens on an ephemeral port and refuses a wildcard address", async () => {
    const { port, server } = await startHost();
    expect(port).toBeGreaterThan(0);
    const other = createHostServer({ http, crypto, store: createSharedStore({ fs, path, root: tmpdir() }), accessHash: hashPassword(PASSWORD, crypto) });
    await expect(other.listen(0, "0.0.0.0")).rejects.toBeTruthy();
    await other.close();
    await server.close();
    await server.close(); // twice is fine
  });

  it("401 without the password or with a wrong one, before anything else", async () => {
    const h = await startHost();
    for (const key of [null, "", "wrong"]) {
      for (const [route, init] of [["/threads", {}], ["/threads/t1", {}], ["/events", {}], ["/nothing", {}], ["/threads/t1", { method: "PUT", body: "{}" }]] as const) {
        const r = await h.call(route, { ...init, key });
        expect(r.status).toBe(401);
        expect((await r.json()) as { error: string }).toHaveProperty("error");
      }
    }
    expect(h.store.list()).toEqual([]); // nothing written
  });

  it("PUT then GET: the thread is served and stored on disk; a second PUT returns the merged thread", async () => {
    const h = await startHost();
    expect((await h.put(thread())).status).toBe(200);
    const r = await h.call("/threads/t1");
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ id: "t1", ownerPc: "PC-A", scope: "shared" });
    expect(fs.existsSync(path.join(h.root, "Frag", "Shared", "t1", "thread.json"))).toBe(true);
    const merged = await (await h.put(thread({ ownerPc: "PC-B", updatedAt: "2026-12-12T10:05:00.000Z", messages: [msg("m2", 2, "from B")] }))).json();
    expect(merged.messages.map((m: { id: string }) => m.id)).toEqual(["m1", "m2"]);
    expect(merged.ownerPc).toBe("PC-A");
    const list = await (await h.call("/threads")).json();
    expect(list.map((t: { id: string }) => t.id)).toEqual(["t1"]);
  });

  it("404 for an unknown thread and an unknown route; ids that climb out are never served", async () => {
    const h = await startHost();
    expect((await h.call("/threads/nope")).status).toBe(404);
    expect((await h.call("/else")).status).toBe(404);
    for (const id of ["..%2F..%2Fetc%2Fpasswd", "..", "a%2Fb"]) expect([400, 404]).toContain((await h.call(`/threads/${id}`)).status);
  });

  it("400 for bad input: bad JSON, id mismatch, a Local thread, a message without its fields", async () => {
    const h = await startHost();
    expect((await h.call("/threads/t1", { method: "PUT", body: "{nope" })).status).toBe(400);
    expect((await h.call("/threads/t2", { method: "PUT", body: JSON.stringify(thread()) })).status).toBe(400);
    expect((await h.put(thread({ scope: "local" }))).status).toBe(400);
    expect((await h.put(thread({ messages: [{ id: "m1" }] }))).status).toBe(400);
    expect(h.store.list()).toEqual([]);
  });

  it("413 for a body over MAX_BODY", async () => {
    const h = await startHost();
    const r = await h.put(thread({ title: "x".repeat(MAX_BODY + 1) }));
    expect(r.status).toBe(413);
    expect(h.store.list()).toEqual([]);
  });

  it("/events streams thread-changed after each accepted PUT", async () => {
    const h = await startHost();
    const ac = new AbortController();
    const res = await h.call("/events", { signal: ac.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/event-stream/);
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let text = "";
    const read = (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        text += dec.decode(value);
        if (text.includes("thread-changed") && text.includes("\n\n", text.indexOf("thread-changed"))) return;
      }
    })();
    await h.put(thread());
    await Promise.race([read, new Promise((_, rej) => setTimeout(() => rej(new Error("no event")), 3000))]);
    ac.abort();
    const block = text.slice(text.indexOf("event: thread-changed"));
    expect(block).toMatch(/^event: thread-changed\ndata: /);
    expect(JSON.parse(block.split("\n")[1].slice("data: ".length))).toMatchObject({ id: "t1" });
  });

  it("close() ends an open /events stream, so it never hangs", async () => {
    const h = await startHost();
    const res = await h.call("/events");
    const reader = res.body!.getReader();
    const closed = h.server.close();
    await Promise.race([closed, new Promise((_, rej) => setTimeout(() => rej(new Error("close hung")), 3000))]);
    await expect(reader.read().then((r) => r.done)).resolves.toBe(true);
  });
});
