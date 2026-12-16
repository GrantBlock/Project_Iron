// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// T8 acceptance tests for `@netting/jolt-client` (Lydia, written before any code). Contract: ../../app/test/T8-CONTRACT.md section 1.
// Two kinds of server: the T2 fake Netting Agent from ../../app/test/fakes (in stub mode: its /v1/jolt/* stubs answer `cancelled`,
// a stub Item, `{items: []}` and `{ok: true}`), and a tiny canned server of this file for the answers the stub cannot give (errors,
// pin/unpin, malformed bodies). Synthetic data only.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createJoltClient,
  JoltBadRequest,
  JoltError,
  JoltForbidden,
  JoltNotFound,
  JoltProtocolError,
  JoltUnauthorized,
  JoltUnavailable,
} from "../src/index";
import { start as startAgent } from "../../app/test/fakes/fakeAgent";
import { start as startCore } from "../../app/test/fakes/fakeCore";

const clientDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// ---- helpers ----

interface Rec {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

/** Wraps a fetch: records every call (url, method, headers, parsed JSON body), then calls `inner`. */
function recorder(inner: typeof fetch = fetch) {
  const calls: Rec[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    let body: unknown;
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    calls.push({ url: String(input instanceof Request ? input.url : input), method: (init?.method ?? "GET").toUpperCase(), headers: new Headers(init?.headers), body });
    return inner(input, init);
  }) as typeof fetch;
  return { fetch: f, calls };
}

/** A fetch that fails like a refused connection `failures` times, then calls `inner`. */
function flaky(failures: number, inner: typeof fetch = fetch) {
  let n = 0;
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    n++;
    if (n <= failures) throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:1"), { code: "ECONNREFUSED" }) });
    return inner(input, init);
  }) as typeof fetch;
  return { fetch: f, count: () => n };
}

interface Canned {
  url: string;
  port: number;
  seen: { method: string; url: string; headers: IncomingMessage["headers"]; body: string }[];
  /** What the next requests answer: a function of the request. */
  reply: (fn: (req: { method: string; url: string; body: unknown }) => { status: number; json?: unknown; text?: string }) => void;
  close: () => Promise<void>;
}

async function canned(): Promise<Canned> {
  const seen: Canned["seen"] = [];
  let fn: Parameters<Canned["reply"]>[0] = () => ({ status: 200, json: {} });
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      seen.push({ method: req.method ?? "GET", url: req.url ?? "/", headers: req.headers, body });
      let parsed: unknown = undefined;
      try {
        parsed = body ? JSON.parse(body) : undefined;
      } catch {
        parsed = body;
      }
      const a = fn({ method: req.method ?? "GET", url: req.url ?? "/", body: parsed });
      res.writeHead(a.status, { "content-type": a.text !== undefined ? "text/plain" : "application/json" });
      res.end(a.text !== undefined ? a.text : JSON.stringify(a.json ?? {}));
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    seen,
    reply: (f) => {
      fn = f;
    },
    close: () => new Promise<void>((ok) => server.close(() => ok())),
  };
}

const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
const HASH = "0".repeat(64);
const NOW = "2026-12-13T08:00:00.000Z";

const item = (over: Record<string, unknown> = {}) => ({
  id: "item-1",
  scope: "shared",
  name: "snip-1.png",
  kind: "file",
  mime: "image/png",
  size: 4,
  sha256: HASH,
  path: "/Inbox/snip-1.png",
  sourceDevice: "dev-1",
  sourceApp: "frag",
  createdAt: NOW,
  modifiedAt: NOW,
  version: 1,
  trashed: false,
  tags: [],
  format: "plain",
  ...over,
});
const cleanClip = (over: Record<string, unknown> = {}) => ({
  id: "clip-1",
  deviceId: "dev-1",
  sourceApp: "other-app",
  capturedAt: NOW,
  type: "text",
  content: "synthetic text",
  preview: "synthetic text",
  size: 14,
  sha256: HASH,
  filter: { status: "clean" },
  ...over,
});
const pinned = (over: Record<string, unknown> = {}) => ({
  id: "pin-1",
  clipId: "clip-1",
  type: "text",
  content: "synthetic text",
  sourceDevice: "dev-1",
  sourceApp: "other-app",
  capturedAt: NOW,
  pinnedBy: "dev-1",
  pinnedAt: NOW,
  ...over,
});

const until = async (fn: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error("timed out waiting for a condition");
    await new Promise((r) => setTimeout(r, 20));
  }
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const PICK = { purpose: "Add photo", accept: ["image/*"], sources: ["recent", "clipboard", "local", "shared"] as ("recent" | "clipboard" | "local" | "shared")[] };

// ---- against the fake Agent ----

describe("client against the fake Agent", () => {
  let core: Awaited<ReturnType<typeof startCore>>;
  let agent: Awaited<ReturnType<typeof startAgent>>;
  beforeAll(async () => {
    core = await startCore({});
    agent = await startAgent({ coreUrl: core.url });
  });
  afterAll(async () => {
    await agent.stop();
    await core.stop();
  });

  const fast = { retries: 3, backoffMs: 1 };

  it("createJoltClient takes baseUrl or port (the same address); neither means the app default port 3800 (A)", async () => {
    const byUrl = recorder();
    const a = createJoltClient({ baseUrl: agent.url, fetch: byUrl.fetch, ...fast });
    const { token } = await a.register("frag");
    expect(token.length).toBeGreaterThanOrEqual(16);
    const byPort = recorder();
    const b = createJoltClient({ port: agent.port, token, fetch: byPort.fetch, ...fast });
    await b.list({});
    expect(byPort.calls[0]!.url.startsWith(`http://127.0.0.1:${agent.port}/v1/jolt/list`)).toBe(true);
    const none = createJoltClient({ fetch: (async () => { throw new TypeError("fetch failed"); }) as typeof fetch, retries: 0 });
    const seen: string[] = [];
    const c = createJoltClient({ fetch: (async (u: string | URL | Request) => { seen.push(String(u)); return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { "content-type": "application/json" } }); }) as typeof fetch });
    await c.list({});
    expect(seen[0]!.startsWith("http://127.0.0.1:3800/v1/jolt/list")).toBe(true);
    await expect(none.list({})).rejects.toBeInstanceOf(JoltUnavailable);
  });

  it("only loopback addresses are accepted (App to Agent is loopback only)", () => {
    expect(() => createJoltClient({ baseUrl: "http://example.com:3800" })).toThrow();
    expect(() => createJoltClient({ baseUrl: "https://10.0.0.5:3800" })).toThrow();
    expect(() => createJoltClient({ baseUrl: "http://localhost:3800" })).not.toThrow();
    expect(() => createJoltClient({ baseUrl: "http://127.0.0.1:3800" })).not.toThrow();
  });

  it("register(appName): POST /v1/apps/register {app}; resolves {app, token}; the token is kept and sent on every later call", async () => {
    const r = recorder();
    const client = createJoltClient({ baseUrl: agent.url, fetch: r.fetch, ...fast });
    expect(client.token).toBeUndefined();
    const reg = await client.register("collide");
    expect(reg.app).toBe("collide");
    expect(typeof reg.token).toBe("string");
    expect(client.token).toBe(reg.token);
    expect(r.calls[0]!.method).toBe("POST");
    expect(new URL(r.calls[0]!.url).pathname).toBe("/v1/apps/register");
    expect(r.calls[0]!.body).toMatchObject({ app: "collide" });
    await client.list({});
    expect(r.calls[1]!.headers.get("authorization")).toBe(`Bearer ${reg.token}`);
  });

  it("register passes the grants the app asks for (shown in the approval prompt)", async () => {
    const r = recorder();
    const client = createJoltClient({ baseUrl: agent.url, fetch: r.fetch, ...fast });
    await client.register("collide", { grants: [{ scope: "shared", folder: "/Inbox" }] });
    expect(r.calls[0]!.body).toEqual({ app: "collide", grants: [{ scope: "shared", folder: "/Inbox" }] });
  });

  it("an unknown app name is a JoltBadRequest (400)", async () => {
    const client = createJoltClient({ baseUrl: agent.url, ...fast });
    await expect(client.register("not-an-app" as never)).rejects.toBeInstanceOf(JoltBadRequest);
  });

  it("list(query): GET /v1/jolt/list with the query as URL parameters; resolves the items array", async () => {
    const r = recorder();
    const client = createJoltClient({ baseUrl: agent.url, fetch: r.fetch, ...fast });
    await client.register("collide");
    const out = await client.list({ sourceApp: "collide", sessionRef: "sess-1", scope: "shared", type: "item", limit: 20 });
    expect(Array.isArray(out)).toBe(true);
    const call = r.calls[1]!;
    expect(call.method).toBe("GET");
    const u = new URL(call.url);
    expect(u.pathname).toBe("/v1/jolt/list");
    expect(Object.fromEntries(u.searchParams)).toEqual({ sourceApp: "collide", sessionRef: "sess-1", scope: "shared", type: "item", limit: "20" });
    // Nothing set means nothing sent.
    await client.list({});
    expect([...new URL(r.calls[2]!.url).searchParams.keys()]).toEqual([]);
  });

  it("pick(req): POST /v1/jolt/pick with the whole PickRequest; the client adds mode, hostApp (the registered app), multiple:false and a fresh requestId", async () => {
    const r = recorder();
    const client = createJoltClient({ baseUrl: agent.url, fetch: r.fetch, ...fast });
    await client.register("frag");
    const res = await client.pick({ ...PICK, sessionRef: "sess-9", requestId: "req-fixed-1" });
    // The fake's stub answers cancelled (the real flow is in the e2e tests).
    expect(res).toEqual({ requestId: "req-fixed-1", status: "cancelled" });
    const call = r.calls[1]!;
    expect(call.method).toBe("POST");
    expect(new URL(call.url).pathname).toBe("/v1/jolt/pick");
    expect(call.headers.get("content-type")).toMatch(/application\/json/);
    expect(call.body).toEqual({
      requestId: "req-fixed-1",
      hostApp: "frag",
      purpose: "Add photo",
      mode: "pick",
      accept: ["image/*"],
      sources: ["recent", "clipboard", "local", "shared"],
      multiple: false,
      sessionRef: "sess-9",
    });
    await client.pick(PICK);
    await client.pick(PICK);
    const ids = r.calls.slice(2).map((c) => (c.body as { requestId: string }).requestId);
    expect(ids[0]).toMatch(/\S/);
    expect(new Set(ids).size).toBe(2);
  });

  it("R2-2: pick sends `start` (a Shared path or <pc>:/…) and `multiple` when given, and neither by default", async () => {
    const r = recorder();
    const client = createJoltClient({ baseUrl: agent.url, fetch: r.fetch, ...fast });
    await client.register("frag");
    await client.pick({ ...PICK, requestId: "req-start-1", start: "/Snips", multiple: true });
    expect(r.calls[1]!.body).toMatchObject({ requestId: "req-start-1", start: "/Snips", multiple: true, mode: "pick" });
    await client.pick({ ...PICK, requestId: "req-start-2", start: "pc-1:/Documents" });
    expect(r.calls[2]!.body).toMatchObject({ start: "pc-1:/Documents", multiple: false });
    await client.pick({ ...PICK, requestId: "req-start-3" });
    expect(Object.keys(r.calls[3]!.body as object)).not.toContain("start");
    expect((r.calls[3]!.body as { multiple: boolean }).multiple).toBe(false);
  });

  it("pick without a registered app name and without hostApp is a JoltError and sends nothing", async () => {
    const r = recorder();
    const client = createJoltClient({ baseUrl: agent.url, token: "t".repeat(24), fetch: r.fetch, ...fast });
    await expect(client.pick(PICK)).rejects.toBeInstanceOf(JoltError);
    expect(r.calls).toHaveLength(0);
  });

  it("save(req, content): POST /v1/jolt/save, mode save, saveAs {name, mime, blobRef:'inline'} and the bytes as contentBase64", async () => {
    const r = recorder();
    const client = createJoltClient({ baseUrl: agent.url, fetch: r.fetch, ...fast });
    await client.register("collide");
    const res = await client.save({ purpose: "Save snip", saveAs: { name: "snip-a.png", mime: "image/png" }, requestId: "req-save-1" }, PNG);
    expect(res).toEqual({ requestId: "req-save-1", status: "cancelled" });
    const call = r.calls[1]!;
    expect(new URL(call.url).pathname).toBe("/v1/jolt/save");
    expect(call.body).toMatchObject({
      requestId: "req-save-1",
      hostApp: "collide",
      purpose: "Save snip",
      mode: "save",
      multiple: false,
      saveAs: { name: "snip-a.png", mime: "image/png", blobRef: "inline" },
      contentBase64: Buffer.from(PNG).toString("base64"),
    });
    // Text goes as UTF-8.
    await client.save({ purpose: "Save note", saveAs: { name: "note.md", mime: "text/markdown" } }, "# synthetic é");
    expect((r.calls[2]!.body as { contentBase64: string }).contentBase64).toBe(Buffer.from("# synthetic é", "utf8").toString("base64"));
  });

  it("R2-3: save sends `start` (a Shared path or <pc>:/…) when given and not by default", async () => {
    const r = recorder();
    const client = createJoltClient({ baseUrl: agent.url, fetch: r.fetch, ...fast });
    await client.register("collide");
    await client.save({ purpose: "Save snip", saveAs: { name: "a.png", mime: "image/png" }, requestId: "req-save-s1", start: "/Snips" }, PNG);
    expect(r.calls[1]!.body).toMatchObject({ requestId: "req-save-s1", mode: "save", start: "/Snips" });
    await client.save({ purpose: "Save snip", saveAs: { name: "a.png", mime: "image/png" }, requestId: "req-save-s2", start: "pc-1:/Documents" }, PNG);
    expect(r.calls[2]!.body).toMatchObject({ start: "pc-1:/Documents" });
    await client.save({ purpose: "Save snip", saveAs: { name: "a.png", mime: "image/png" }, requestId: "req-save-s3" }, PNG);
    expect(Object.keys(r.calls[3]!.body as object)).not.toContain("start");
  });

  it("save without saveAs or without content is a JoltError and sends nothing", async () => {
    const r = recorder();
    const client = createJoltClient({ baseUrl: agent.url, token: "t".repeat(24), app: "collide", fetch: r.fetch, ...fast });
    await expect(client.save({ purpose: "x" } as never, PNG)).rejects.toBeInstanceOf(JoltError);
    await expect(client.save({ purpose: "x", saveAs: { name: "a.png", mime: "image/png" } } as never)).rejects.toBeInstanceOf(JoltError);
    expect(r.calls).toHaveLength(0);
  });

  it("put(args): POST /v1/jolt/put {name, scope, folder, contentBase64, sessionRef}; resolves the zod-checked Item", async () => {
    const r = recorder();
    const client = createJoltClient({ baseUrl: agent.url, fetch: r.fetch, ...fast });
    await client.register("collide");
    const it1 = await client.put({ blob: PNG, name: "auto-1.png", scope: "shared", folder: "/Inbox", sessionRef: "sess-2" });
    expect(it1.name).toBe("auto-1.png");
    expect(it1.scope).toBe("shared");
    expect(typeof it1.id).toBe("string");
    const call = r.calls[1]!;
    expect(new URL(call.url).pathname).toBe("/v1/jolt/put");
    expect(call.body).toEqual({ name: "auto-1.png", scope: "shared", folder: "/Inbox", sessionRef: "sess-2", contentBase64: Buffer.from(PNG).toString("base64") });
    const it2 = await client.put({ blob: "hello", name: "note.txt", scope: "local" });
    expect(it2.scope).toBe("local");
    expect(r.calls[2]!.body).toEqual({ name: "note.txt", scope: "local", contentBase64: Buffer.from("hello").toString("base64") });
  });

  it("open({itemId}): POST /v1/jolt/open {itemId}; resolves with nothing", async () => {
    const r = recorder();
    const client = createJoltClient({ baseUrl: agent.url, fetch: r.fetch, ...fast });
    await client.register("collide");
    await expect(client.open({ itemId: "item-77" })).resolves.toBeUndefined();
    expect(new URL(r.calls[1]!.url).pathname).toBe("/v1/jolt/open");
    expect(r.calls[1]!.method).toBe("POST");
    expect(r.calls[1]!.body).toEqual({ itemId: "item-77" });
  });

  describe("subscribe(filters, onEvent) over the Agent's /v1/events (SSE)", () => {
    const clip = (id: string, app = "other-app") => cleanClip({ id, sourceApp: app });

    it("delivers zod-checked events matching the filters and returns an unsubscribe that stops them", async () => {
      const client = createJoltClient({ baseUrl: agent.url, ...fast });
      await client.register("shatter");
      const got: { type: string; clip?: { id: string } }[] = [];
      let open = false;
      const off = client.subscribe({ types: ["clip."] }, (e) => got.push(e as never), { onOpen: () => (open = true) });
      expect(typeof off).toBe("function");
      await until(() => open);
      agent.capture(clip("sub-1") as never);
      await until(() => got.length === 1);
      expect(got[0]!.type).toBe("clip.captured");
      expect(got[0]!.clip!.id).toBe("sub-1");
      // An event of another kind (item.changed from a Shared write) is filtered out by types: ["clip."].
      await fetch(`${core.url}/v1/fs/file?path=${encodeURIComponent("/sub-note.txt")}`, { method: "PUT", body: "x" });
      agent.capture(clip("sub-2") as never);
      await until(() => got.length === 2);
      expect(got.map((e) => e.type)).toEqual(["clip.captured", "clip.captured"]);
      off();
      await wait(100);
      agent.capture(clip("sub-3") as never);
      await wait(400);
      expect(got.map((e) => e.clip?.id)).toEqual(["sub-1", "sub-2"]);
    });

    it("no filters means every event type; sourceApp narrows clip events", async () => {
      const client = createJoltClient({ baseUrl: agent.url, ...fast });
      await client.register("shatter");
      const all: string[] = [];
      const onlyShatter: string[] = [];
      let opened = 0;
      const o1 = client.subscribe({}, (e) => all.push(e.type), { onOpen: () => opened++ });
      const o2 = client.subscribe({ sourceApp: "shatter" }, (e) => e.type === "clip.captured" && onlyShatter.push(e.clip.id), { onOpen: () => opened++ });
      await until(() => opened === 2);
      agent.capture(clip("sub-4", "other-app") as never);
      agent.capture(clip("sub-5", "shatter") as never);
      await fetch(`${core.url}/v1/fs/file?path=${encodeURIComponent("/sub-note-2.txt")}`, { method: "PUT", body: "y" });
      await until(() => all.includes("item.changed") && onlyShatter.length === 1);
      expect(all.filter((t) => t === "clip.captured")).toHaveLength(2);
      expect(onlyShatter).toEqual(["sub-5"]);
      o1();
      o2();
    });

    it("unsubscribe closes the connection (the fake stops at once) and calling it twice is harmless", async () => {
      const client = createJoltClient({ baseUrl: agent.url, ...fast });
      await client.register("shatter");
      let open = false;
      const off = client.subscribe({}, () => undefined, { onOpen: () => (open = true) });
      await until(() => open);
      off();
      off();
      const t0 = Date.now();
      await agent.stop();
      await agent.start();
      expect(Date.now() - t0).toBeLessThan(3000);
    });
  });

  describe("errors", () => {
    it("no token and a wrong token: 401 -> JoltUnauthorized (status 401, code 'unauthorized'), a JoltError, not retried", async () => {
      const r = recorder();
      const none = createJoltClient({ baseUrl: agent.url, fetch: r.fetch, ...fast });
      const err = await none.list({}).then(() => null, (e: unknown) => e);
      expect(err).toBeInstanceOf(JoltUnauthorized);
      expect(err).toBeInstanceOf(JoltError);
      expect(err).toBeInstanceOf(Error);
      expect((err as JoltUnauthorized).status).toBe(401);
      expect((err as JoltUnauthorized).code).toBe("unauthorized");
      expect(r.calls).toHaveLength(1);
      const wrong = createJoltClient({ baseUrl: agent.url, token: "w".repeat(32), ...fast });
      await expect(wrong.pick({ ...PICK, hostApp: "frag" })).rejects.toBeInstanceOf(JoltUnauthorized);
      await expect(wrong.put({ blob: "x", name: "a.txt", scope: "shared" })).rejects.toBeInstanceOf(JoltUnauthorized);
      await expect(wrong.open({ itemId: "x" })).rejects.toBeInstanceOf(JoltUnauthorized);
    });

    it("connection refused: the client retries 3 times (4 attempts, A), then rejects JoltUnavailable", async () => {
      const reg = await createJoltClient({ baseUrl: agent.url, ...fast }).register("frag");
      const r = recorder();
      const c2 = createJoltClient({ baseUrl: agent.url, token: reg.token, fetch: r.fetch, ...fast });
      await agent.stop();
      try {
        const t0 = Date.now();
        const err = await c2.list({}).then(() => null, (e: unknown) => e);
        expect(err).toBeInstanceOf(JoltUnavailable);
        expect(err).toBeInstanceOf(JoltError);
        expect(r.calls).toHaveLength(4);
        expect(Date.now() - t0).toBeLessThan(5000);
        // `retries` is the option: 0 means one attempt.
        const r0 = recorder();
        await expect(createJoltClient({ baseUrl: agent.url, token: reg.token, fetch: r0.fetch, retries: 0, backoffMs: 1 }).open({ itemId: "x" })).rejects.toBeInstanceOf(JoltUnavailable);
        expect(r0.calls).toHaveLength(1);
      } finally {
        await agent.start();
      }
      // The same Agent, back on the same port, answers again with the same token.
      await expect(c2.list({})).resolves.toEqual([]);
    });

    it("a refused connection that comes back within the retries succeeds", async () => {
      const reg = await createJoltClient({ baseUrl: agent.url, ...fast }).register("frag");
      const f = flaky(2);
      const client = createJoltClient({ baseUrl: agent.url, token: reg.token, fetch: f.fetch, ...fast });
      await expect(client.list({})).resolves.toEqual([]);
      expect(f.count()).toBe(3);
      const g = flaky(3);
      await expect(createJoltClient({ baseUrl: agent.url, token: reg.token, fetch: g.fetch, ...fast }).list({})).resolves.toEqual([]);
      expect(g.count()).toBe(4);
      const h = flaky(4);
      await expect(createJoltClient({ baseUrl: agent.url, token: reg.token, fetch: h.fetch, ...fast }).list({})).rejects.toBeInstanceOf(JoltUnavailable);
      expect(h.count()).toBe(4);
    });

    it("the default backoff grows between attempts (A: not shorter than the option says)", async () => {
      const stamps: number[] = [];
      const f = (async () => {
        stamps.push(Date.now());
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch;
      const client = createJoltClient({ baseUrl: "http://127.0.0.1:1", fetch: f, retries: 3, backoffMs: 30 });
      await expect(client.list({})).rejects.toBeInstanceOf(JoltUnavailable);
      expect(stamps).toHaveLength(4);
      const gaps = stamps.slice(1).map((t, i) => t - stamps[i]!);
      for (const g of gaps) expect(g).toBeGreaterThanOrEqual(25);
      expect(gaps[2]!).toBeGreaterThanOrEqual(gaps[0]!);
    });
  });
});

// ---- against a canned server: the answers the fake's stubs do not give ----

describe("client against canned answers", () => {
  let s: Canned;
  beforeAll(async () => {
    s = await canned();
  });
  afterAll(async () => {
    await s.close();
  });
  const make = (over: Record<string, unknown> = {}) => createJoltClient({ baseUrl: s.url, token: "c".repeat(24), app: "collide", retries: 3, backoffMs: 1, ...over });
  const err = (code: string, message = "x") => ({ error: { code, message } });

  it("each status is its own typed error with status and the server's code; none is retried", async () => {
    const cases: [number, string, new (...a: never[]) => Error][] = [
      [400, "bad_request", JoltBadRequest],
      [401, "unauthorized", JoltUnauthorized],
      [403, "not_granted", JoltForbidden],
      [404, "unknown_item", JoltNotFound],
      [502, "core_unreachable", JoltUnavailable],
      [500, "internal", JoltUnavailable],
    ];
    for (const [status, code, cls] of cases) {
      s.seen.length = 0;
      s.reply(() => ({ status, json: err(code, `synthetic ${status}`) }));
      const e = await make().open({ itemId: "i-1" }).then(() => null, (x: unknown) => x);
      expect(e, String(status)).toBeInstanceOf(cls);
      expect(e).toBeInstanceOf(JoltError);
      expect((e as JoltError).status).toBe(status);
      expect((e as JoltError).code).toBe(code);
      expect((e as JoltError).message).toContain(`synthetic ${status}`);
      expect(s.seen, String(status)).toHaveLength(1);
    }
  });

  it("an error body that is not JSON still gives the typed error for its status", async () => {
    s.reply(() => ({ status: 401, text: "nope" }));
    await expect(make().list({})).rejects.toBeInstanceOf(JoltUnauthorized);
    s.reply(() => ({ status: 403, text: "<html>no</html>" }));
    await expect(make().list({})).rejects.toBeInstanceOf(JoltForbidden);
  });

  it("pin(clipId, opts): POST /v1/jolt/pin {clipId, label, sessionRef}; resolves the PinnedClip; unpin(id): POST /v1/jolt/unpin {pinnedId}", async () => {
    s.seen.length = 0;
    s.reply(({ url }) => (url.startsWith("/v1/jolt/pin") ? { status: 200, json: pinned({ label: "keep" }) } : { status: 200, json: { ok: true } }));
    const c = make();
    const p = await c.pin("clip-1", { label: "keep", sessionRef: "sess-3" });
    expect(p.id).toBe("pin-1");
    expect(p.clipId).toBe("clip-1");
    expect(s.seen[0]!.method).toBe("POST");
    expect(s.seen[0]!.url).toBe("/v1/jolt/pin");
    expect(JSON.parse(s.seen[0]!.body)).toEqual({ clipId: "clip-1", label: "keep", sessionRef: "sess-3" });
    expect(s.seen[0]!.headers.authorization).toBe(`Bearer ${"c".repeat(24)}`);
    await c.pin("clip-1");
    expect(JSON.parse(s.seen[1]!.body)).toEqual({ clipId: "clip-1" });
    await expect(c.unpin("pin-1")).resolves.toBeUndefined();
    expect(s.seen[2]!.url).toBe("/v1/jolt/unpin");
    expect(JSON.parse(s.seen[2]!.body)).toEqual({ pinnedId: "pin-1" });
  });

  it("pin of a masked or blocked clip is a JoltForbidden (clip_refused)", async () => {
    s.reply(() => ({ status: 403, json: err("clip_refused", "A masked or blocked clip can never be pinned.") }));
    const e = await make().pin("clip-masked").then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(JoltForbidden);
    expect((e as JoltForbidden).code).toBe("clip_refused");
  });

  it("results are zod-checked: a body that does not fit the schema is a JoltProtocolError (not a wrong object)", async () => {
    s.reply(() => ({ status: 200, json: { items: [{ id: "x" }] } }));
    await expect(make().list({})).rejects.toBeInstanceOf(JoltProtocolError);
    s.reply(() => ({ status: 200, json: { requestId: "r", status: "maybe" } }));
    await expect(make().pick({ ...PICK })).rejects.toBeInstanceOf(JoltProtocolError);
    s.reply(() => ({ status: 200, json: { id: "no-fields" } }));
    await expect(make().put({ blob: "x", name: "a.txt", scope: "shared" })).rejects.toBeInstanceOf(JoltProtocolError);
    s.reply(() => ({ status: 200, json: { ok: false } }));
    await expect(make().open({ itemId: "i" })).rejects.toBeInstanceOf(JoltProtocolError);
    s.reply(() => ({ status: 200, text: "not json" }));
    await expect(make().list({})).rejects.toBeInstanceOf(JoltProtocolError);
    s.reply(() => ({ status: 200, json: { app: "frag", token: "short" } }));
    await expect(make().register("frag")).rejects.toBeInstanceOf(JoltProtocolError);
  });

  it("a good pick result passes: an Item entry and a clean clip entry, with localPath", async () => {
    const ok = { requestId: "r-1", status: "ok", items: [{ kind: "item", item: item() }, { kind: "clip", clip: cleanClip() }], localPath: "/tmp/synthetic/snip-1.png" };
    s.reply(() => ({ status: 200, json: ok }));
    const res = await make().pick({ ...PICK, requestId: "r-1" });
    expect(res).toEqual(ok);
  });

  it("defence in depth: a masked or blocked clip in a pick result or a list answer is a JoltProtocolError (never handed to the host)", async () => {
    const stub = cleanClip({ id: "clip-m", filter: { status: "masked", reason: "secret-pattern", rule: "synthetic-rule" } });
    delete (stub as { content?: string }).content;
    stub.preview = "";
    s.reply(() => ({ status: 200, json: { requestId: "r-2", status: "ok", items: [{ kind: "clip", clip: stub }] } }));
    await expect(make().pick({ ...PICK, requestId: "r-2" })).rejects.toBeInstanceOf(JoltProtocolError);
    s.reply(() => ({ status: 200, json: { items: [stub] } }));
    await expect(make().list({ type: "clip" })).rejects.toBeInstanceOf(JoltProtocolError);
    // A masked clip that still carries content is invalid on its own (the T2 schema rule).
    const leaking = cleanClip({ id: "clip-l", filter: { status: "masked", reason: "secret-pattern" } });
    s.reply(() => ({ status: 200, json: { requestId: "r-3", status: "ok", items: [{ kind: "clip", clip: leaking }] } }));
    await expect(make().pick({ ...PICK, requestId: "r-3" })).rejects.toBeInstanceOf(JoltProtocolError);
    // A pinned clip and an item are fine in a list; so is a clean clip.
    s.reply(() => ({ status: 200, json: { items: [item(), pinned(), cleanClip()] } }));
    const out = await make().list({});
    expect(out).toHaveLength(3);
  });

  it("a pick that waits a long time is not cut off by the client (no default timeout; the user decides)", async () => {
    s.reply(() => ({ status: 200, json: { requestId: "r-4", status: "cancelled" } }));
    await expect(make().pick({ ...PICK, requestId: "r-4" })).resolves.toEqual({ requestId: "r-4", status: "cancelled" });
  });
});

// ---- purity: the kit stands alone (Apache-2.0, no import from the app) ----

describe("purity", () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      if (n === "node_modules" || n === "dist" || n.startsWith(".")) return [];
      const p = join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });
  const all = walk(clientDir);
  const srcDir = join(clientDir, "src");
  const srcFiles = existsSync(srcDir) ? walk(srcDir).filter((f) => f.endsWith(".ts")) : [];
  const importsOf = (text: string): string[] => {
    const out: string[] = [];
    for (const m of text.matchAll(/(?:^|\n)\s*(?:import|export)\b[^"'`;]*?\bfrom\s*["']([^"']+)["']/g)) out.push(m[1]!);
    for (const m of text.matchAll(/\bimport\s*["']([^"']+)["']/g)) out.push(m[1]!);
    for (const m of text.matchAll(/\b(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)/g)) out.push(m[1]!);
    return out;
  };

  it("src has the kit (index.ts at least)", () => {
    expect(srcFiles.map((f) => relative(srcDir, f))).toContain("index.ts");
  });

  it("no file in src imports from the app, the fakes or anything outside src; only relative files inside src and zod", () => {
    for (const f of srcFiles) {
      for (const spec of importsOf(readFileSync(f, "utf8"))) {
        if (spec.startsWith(".")) {
          const target = resolve(dirname(f), spec);
          expect(target === srcDir || target.startsWith(srcDir + sep), `${relative(clientDir, f)} imports ${spec}`).toBe(true);
          expect(/(^|[\\/])app([\\/]|$)/.test(spec), `${relative(clientDir, f)} imports ${spec}`).toBe(false);
        } else {
          expect(spec, `${relative(clientDir, f)} imports ${spec}`).toBe("zod");
        }
      }
    }
  });

  it("every .ts file of the client package starts with the Apache-2.0 SPDX line", () => {
    const ts = all.filter((f) => f.endsWith(".ts"));
    expect(ts.length).toBeGreaterThan(2);
    for (const f of ts) expect(readFileSync(f, "utf8").split("\n")[0], relative(clientDir, f)).toBe("// SPDX-License-Identifier: Apache-2.0");
  });

  it("package.json: @netting/jolt-client, private, Apache-2.0, zod the only runtime dependency, versions as the app", () => {
    const pkg = JSON.parse(readFileSync(join(clientDir, "package.json"), "utf8")) as Record<string, Record<string, string> | string | boolean>;
    const app = JSON.parse(readFileSync(join(clientDir, "..", "app", "package.json"), "utf8")) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
    expect(pkg.name).toBe("@netting/jolt-client");
    expect(pkg.private).toBe(true);
    expect(pkg.license).toBe("Apache-2.0");
    expect(Object.keys(pkg.dependencies as Record<string, string>)).toEqual(["zod"]);
    expect((pkg.dependencies as Record<string, string>).zod).toBe(app.dependencies.zod);
    const dev = pkg.devDependencies as Record<string, string>;
    for (const k of ["vitest", "typescript"]) expect(dev[k], k).toBe(app.devDependencies[k]);
  });

  it("README.md carries the contract: SPDX line, every call and every error class", () => {
    const p = join(clientDir, "README.md");
    expect(existsSync(p)).toBe(true);
    const text = readFileSync(p, "utf8");
    expect(text.split("\n")[0]).toBe("<!-- SPDX-License-Identifier: Apache-2.0 -->");
    for (const w of ["createJoltClient", "register", "pick", "save", "put", "list", "subscribe", "pin", "unpin", "open", "JoltUnauthorized", "JoltUnavailable", "JoltForbidden", "JoltProtocolError", "localPath"]) {
      expect(text, w).toContain(w);
    }
  });

  it("R2-2: README.md documents `start`, `multiple` and that pick resolves when the user presses Open in <Host> in Jolt", () => {
    const text = readFileSync(join(clientDir, "README.md"), "utf8");
    expect(text).toContain("`start`");
    expect(text).toContain("`multiple`");
    expect(text).toMatch(/Open in/);
  });
});
