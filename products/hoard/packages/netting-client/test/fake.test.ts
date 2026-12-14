// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Page, Clip, FragItem, FragSession, MobilePort, NodeStatus, Device } from "@hoard/netting-api";
import { startFake, TOKEN, type Fake } from "./helpers";

// H2: the fake Netting server gains the contract's endpoints (TEST-CONTRACT "Fake server additions").
// Checked here with plain fetch so the client tests can rely on it.
let fake: Fake;
beforeAll(async () => {
  fake = await startFake();
});
afterAll(() => fake.close());
beforeEach(() => fake.ctl.reset());

const auth = { authorization: `Bearer ${TOKEN}` };
const req = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  fetch(fake.baseUrl + "/api/v1" + path, { ...init, headers: { ...auth, ...(init.headers ?? {}) } });
const post = (path: string, body: unknown, key?: string, extra: Record<string, string> = {}) =>
  req(path, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}), ...extra },
  });

describe("H2 fake: auth and errors", () => {
  it("/health needs no token; everything else answers 401 { code, message } without or with a wrong token", async () => {
    expect((await fetch(fake.baseUrl + "/api/v1/health")).status).toBe(200);
    for (const headers of [{}, { authorization: "Bearer nope" }, { authorization: "Basic abc" }] as Array<Record<string, string>>) {
      const res = await fetch(fake.baseUrl + "/api/v1/nodes", { headers });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ code: "unauthorized", message: expect.any(String) });
    }
    expect((await fake.ctl.auth()).failures).toBe(3);
  });

  it("errors are flat { code, message } (also 404 and 405)", async () => {
    const res = await req("/does-not-exist");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: expect.any(String), message: expect.any(String) });
  });

  it("/__fake/log lists requests with method, URL and lower-case headers, not the control calls", async () => {
    await req("/nodes?x=1");
    const log = await fake.ctl.log();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ n: 1, method: "GET", url: "/api/v1/nodes?x=1", status: 200 });
    expect(log[0].headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("fail, drop, respond and revoke controls work and count down", async () => {
    await fake.ctl.fail("GET /api/v1/nodes", 503, 2);
    expect((await req("/nodes")).status).toBe(503);
    expect((await req("/nodes")).status).toBe(503);
    expect((await req("/nodes")).status).toBe(200);
    await fake.ctl.respond("GET /api/v1/nodes", { custom: true }, 200, 1);
    expect(await (await req("/nodes")).json()).toEqual({ custom: true });
    await fake.ctl.drop("GET /api/v1/nodes");
    await expect(req("/nodes")).rejects.toBeTruthy();
    expect((await req("/nodes")).status).toBe(200);
    await fake.ctl.revoke();
    expect((await req("/nodes")).status).toBe(401);
    await fake.ctl.reset();
    expect((await req("/nodes")).status).toBe(200);
  });
});

describe("H2 fake: contract endpoints answer in the contract's shapes", () => {
  it("GET /me, /nodes, /nodes/pc-1, /jolt/clips, /frag/sessions, /frag/sessions/sess-1, /ports?mobile=true", async () => {
    expect(Device.safeParse(await (await req("/me")).json()).success).toBe(true);
    const nodes = Page(NodeStatus).safeParse(await (await req("/nodes")).json());
    expect(nodes.success).toBe(true);
    const ids = nodes.success ? nodes.data.items.map((n: { id: string }) => n.id) : [];
    expect(ids).toEqual(expect.arrayContaining(["pc-1", "pc-2"]));
    expect(NodeStatus.safeParse(await (await req("/nodes/pc-1")).json()).success).toBe(true);
    const clips = Page(Clip).safeParse(await (await req("/jolt/clips?scope=shared")).json());
    expect(clips.success && clips.data.items.length >= 2 && clips.data.items.some((c: { masked: boolean }) => c.masked)).toBe(true);
    const sessions = Page(FragSession).safeParse(await (await req("/frag/sessions")).json());
    expect(sessions.success && sessions.data.items.some((s: { id: string }) => s.id === "sess-1")).toBe(true);
    expect((await req("/frag/sessions/sess-1")).status).toBe(200);
    expect(Page(MobilePort).safeParse(await (await req("/ports?mobile=true")).json()).success).toBe(true);
  });

  it("lists use cursors: limit=1 gives nextCursor, which gives the next page, ending with null", async () => {
    const seen: string[] = [];
    let cursor: string | null = "";
    for (let i = 0; i < 10 && cursor !== null; i++) {
      const q: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
      const page = (await (await req(`/jolt/clips?limit=1${q}`)).json()) as { items: Array<{ id: string }>; nextCursor: string | null };
      expect(page.items.length).toBeLessThanOrEqual(1);
      seen.push(...page.items.map((c) => c.id));
      cursor = page.nextCursor;
    }
    expect(cursor).toBeNull();
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("list responses carry an ETag; If-None-Match with it gives 304 with no body", async () => {
    const r1 = await req("/nodes");
    const etag = r1.headers.get("etag");
    expect(etag).toBeTruthy();
    const r2 = await req("/nodes", { headers: { "if-none-match": etag! } });
    expect(r2.status).toBe(304);
    expect(await r2.text()).toBe("");
  });
});

describe("H2 fake: idempotency, If-Match, uploads", () => {
  it("a POST without Idempotency-Key is 400 idempotency_key_required", async () => {
    const res = await post("/frag/sessions/sess-1/notes", { body: "x" });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("idempotency_key_required");
  });

  it("same key: same status and body, `Idempotent-Replay: true`, one change; a new key is a new change", async () => {
    const a = await post("/frag/sessions/sess-1/notes", { body: "x" }, "k-1");
    expect(a.status).toBe(201);
    expect(FragItem.safeParse(await a.clone().json()).success).toBe(true);
    const b = await post("/frag/sessions/sess-1/notes", { body: "x" }, "k-1");
    expect(b.status).toBe(201);
    expect(b.headers.get("idempotent-replay")).toBe("true");
    expect(await b.json()).toEqual(await a.json());
    await post("/frag/sessions/sess-1/notes", { body: "y" }, "k-2");
    const notes = (await fake.ctl.effects()).filter((e) => e.kind === "note");
    expect(notes.map((n) => [n.idempotencyKey, n.body])).toEqual([["k-1", "x"], ["k-2", "y"]]);
  });

  it("PUT /jolt/files/{id}: stale If-Match is 412, missing is 428, matching is 200 with a new etag", async () => {
    const put = (etag: string | undefined, body: string, key: string) =>
      req("/jolt/files/file-1", { method: "PUT", body, headers: { "content-type": "text/markdown", "idempotency-key": key, ...(etag ? { "if-match": etag } : {}) } });
    expect((await put(undefined, "a", "p0")).status).toBe(428);
    expect((await put("etag-wrong", "a", "p1")).status).toBe(412);
    const ok = await put("etag-1", "a", "p2");
    expect(ok.status).toBe(200);
    const { etag } = await ok.json();
    expect(etag).toBeTruthy();
    expect(etag).not.toBe("etag-1");
    const stale = await put("etag-1", "b", "p3");
    expect(stale.status).toBe(412);
    expect((await stale.json()).code).toBe("precondition_failed");
    expect((await put(etag, "c", "p4")).status).toBe(200);
  });

  it("uploads: POST /uploads, PUT parts (1-based), complete with SHA-256; a wrong hash is 422 and the upload stays incomplete", async () => {
    const data = new Uint8Array(6 * 1024 * 1024).map((_, i) => i % 251);
    const created = await post("/uploads", { name: "a.bin", mime: "application/octet-stream", size: data.length }, "u-1");
    expect(created.status).toBe(201);
    const { id, partSize, partCount } = await created.json();
    expect(partSize).toBe(5 * 1024 * 1024);
    expect(partCount).toBe(2);
    const part = (n: number, bytes: Uint8Array) =>
      req(`/uploads/${id}/parts/${n}`, { method: "PUT", body: bytes as BodyInit, headers: { "content-type": "application/octet-stream" } });
    expect((await part(1, data.subarray(0, partSize))).status).toBe(200);
    expect((await post(`/uploads/${id}/complete`, { sha256: "0".repeat(64) }, "c-0")).status).toBe(422); // part 2 missing
    expect((await part(2, data.subarray(partSize))).status).toBe(200);
    expect((await post(`/uploads/${id}/complete`, { sha256: "0".repeat(64) }, "c-1")).status).toBe(422);
    expect((await fake.ctl.upload(id)).complete).toBe(false);
    const { createHash } = await import("node:crypto");
    const good = createHash("sha256").update(data).digest("hex");
    expect((await post(`/uploads/${id}/complete`, { sha256: good }, "c-2")).status).toBe(200);
    expect(await fake.ctl.upload(id)).toMatchObject({ complete: true, sha256: good, parts: [1, 2] });
  });
});

describe("H2 fake: SSE", () => {
  it("/events streams text/event-stream with `id:` and `event:` lines and replays after Last-Event-ID", async () => {
    const id1 = await fake.ctl.emit("port.removed", { id: "p1" });
    const id2 = await fake.ctl.emit("port.removed", { id: "p2" });
    const res = await req("/events", { headers: { accept: "text/event-stream", "last-event-id": id1 } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    let text = "";
    const dec = new TextDecoder();
    while (!text.includes(`id: ${id2}`)) {
      const { value, done } = await reader.read();
      if (done) break;
      text += dec.decode(value);
    }
    await reader.cancel();
    expect(text).toContain(`id: ${id2}`);
    expect(text).toContain("event: port.removed");
    expect(text).not.toContain(`id: ${id1}\n`);
  });
});
