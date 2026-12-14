// @vitest-environment node
// Hrongar's regression tests for H2 review r1 (reviews/H2-review-r1.md). Lydia's files are not edited; this file
// only uses her helpers.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "@hoard/netting-api";
import { createClient, createMemoryStorage, createSseParser, uploadFile } from "@hoard/netting-client";
import { hits, instantClock, makeBytes, makeClient, manualClock, partNumbers, sha256Hex, startFake, TOKEN, type Fake } from "./helpers";
import { nodeStatus } from "../../netting-api/test/fixtures";

let fake: Fake;
beforeAll(async () => {
  fake = await startFake();
});
afterAll(() => fake.close());
beforeEach(() => fake.ctl.reset());

const MB = 1024 * 1024;
const until = (pred: () => boolean) => vi.waitFor(() => expect(pred()).toBe(true), { timeout: 5000, interval: 5 });
const respondOnce = (match: string, body: unknown, status = 200) => fake.ctl.post("/__fake/respond", { match, status, body, times: 1 });

describe("r1 must-fix 1: every SSE subscriber gets every event", () => {
  it("two subscribers both receive both events; a late subscriber starts live, without Last-Event-ID", async () => {
    const { client } = makeClient(fake);
    const a: string[] = [];
    const b: string[] = [];
    const sa: string[] = [];
    const sb: string[] = [];
    const ua = client.events.subscribe((e) => a.push(e.id), { onState: (s) => sa.push(s) });
    const ub = client.events.subscribe((e) => b.push(e.id), { onState: (s) => sb.push(s) });
    await until(() => sa.includes("open") && sb.includes("open"));
    await fake.ctl.emit("node.status", nodeStatus);
    await fake.ctl.emit("node.status", nodeStatus);
    await until(() => a.length === 2 && b.length === 2);
    expect(a).toEqual(b);

    const c: string[] = [];
    const sc: string[] = [];
    const uc = client.events.subscribe((e) => c.push(e.id), { onState: (s) => sc.push(s) });
    await until(() => sc.includes("open"));
    const id3 = await fake.ctl.emit("node.status", nodeStatus);
    await until(() => c.length === 1 && a.length === 3 && b.length === 3);
    expect(c).toEqual([id3]);
    const reqs = hits(await fake.ctl.log(), "GET", /\/api\/v1\/events/);
    expect(reqs).toHaveLength(3);
    expect(reqs.every((r) => r.headers["last-event-id"] === undefined)).toBe(true);
    ua();
    ub();
    uc();
  });
});

describe("r1 must-fix 2: a permanently refused outbox item is rejected, not a poison pill", () => {
  it("a 404 note is marked rejected (kept, not retried) and the clip behind it is sent", async () => {
    const { client, storage } = makeClient(fake);
    await client.outbox.enqueue("note", { sessionId: "no-such-session", body: "lost" });
    await client.outbox.enqueue("clip", { type: "text", body: "after" });
    const r1 = await client.outbox.flush();
    expect(r1).toMatchObject({ sent: 1, remaining: 0, blocked: null });
    expect((await fake.ctl.effects()).map((e) => [e.kind, e.body])).toEqual([["clip", "after"]]);
    expect(client.outbox.pendingCount).toBe(0);
    expect(client.outbox.rejectedCount).toBe(1);
    const [item] = await client.outbox.list();
    expect(item).toMatchObject({ kind: "note", state: "rejected", rejected: { status: 404, code: "not_found", conflict: false } });

    await client.outbox.flush();
    expect(hits(await fake.ctl.log(), "POST", /\/notes$/)).toHaveLength(1); // not retried
    // Persisted: a restart still sees it as rejected.
    const again = makeClient(fake, { storage });
    await again.client.ready;
    expect(again.client.outbox.rejectedCount).toBe(1);
    expect(await client.outbox.discard(item.id)).toBe(true);
    expect(await client.outbox.list()).toEqual([]);
  });

  it("a stale md-save (412) is rejected with conflict: true (H8 maps it to the conflict copy)", async () => {
    const { client } = makeClient(fake);
    await client.outbox.enqueue("md-save", { fileId: "file-1", body: "x", etag: "etag-old" });
    expect(await client.outbox.flush()).toMatchObject({ blocked: null, remaining: 0 });
    expect((await client.outbox.list())[0]).toMatchObject({ state: "rejected", rejected: { status: 412, conflict: true } });
  });

  it("the replay loop ends with only rejected items left (no 60 s retry for ever)", async () => {
    const clock = manualClock();
    const { client } = makeClient(fake, { clock });
    await client.outbox.enqueue("note", { sessionId: "no-such-session", body: "lost" });
    client.outbox.start();
    await client.outbox.idle();
    expect(clock.slept).toEqual([]);
    client.outbox.stop();
  });
});

describe("r1 must-fix 3: an upload the server forgot restarts from part 1", () => {
  it("server state lost between part 2 and 3: a keyed resume gets 404, restarts with a new id and completes", async () => {
    const data = makeBytes(20 * MB, 11);
    await fake.ctl.drop("PUT /api/v1/uploads/*/parts/3", "mid-body", 1);
    const { client, storage } = makeClient(fake, { retries: 3 });
    await expect(uploadFile(client, { name: "a.bin", mime: "application/octet-stream", data }, { key: "k1", retries: 0 })).rejects.toMatchObject({
      code: "network_error",
    });
    await fake.ctl.reset(); // the server forgot every upload
    const again = makeClient(fake, { storage, retries: 3 });
    const done = await uploadFile(again.client, { name: "a.bin", mime: "application/octet-stream", data }, { key: "k1" });
    const log = await fake.ctl.log();
    expect(partNumbers(log)).toEqual([3, 1, 2, 3, 4]); // the 404 on part 3, then a full restart
    const creates = hits(log, "POST", /\/api\/v1\/uploads$/);
    expect(creates).toHaveLength(1);
    expect(creates[0].headers["idempotency-key"]).toBe("k1:g1:create");
    expect(await fake.ctl.upload(done.uploadId)).toMatchObject({ complete: true, sha256: sha256Hex(data) });
  });

  it("gives up with upload_lost after the restart limit", async () => {
    await fake.ctl.fail("PUT /api/v1/uploads/*/parts/*", 404, 100);
    const { client } = makeClient(fake, { retries: 0 });
    await expect(uploadFile(client, { name: "a.bin", mime: "x/y", data: makeBytes(1000) })).rejects.toMatchObject({ code: "upload_lost" });
    expect(hits(await fake.ctl.log(), "POST", /\/api\/v1\/uploads$/)).toHaveLength(3);
  });

  it("the fake never pins a 4xx to an idempotency key: complete answers 422, then 200 with the same key", async () => {
    const auth = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };
    const data = makeBytes(1000, 3);
    const created = await (
      await fetch(fake.baseUrl + "/api/v1/uploads", { method: "POST", headers: { ...auth, "idempotency-key": "u" }, body: JSON.stringify({ name: "a", mime: "x/y", size: 1000 }) })
    ).json();
    const complete = () =>
      fetch(fake.baseUrl + `/api/v1/uploads/${created.id}/complete`, { method: "POST", headers: { ...auth, "idempotency-key": "c" }, body: JSON.stringify({ sha256: sha256Hex(data) }) });
    expect((await complete()).status).toBe(422);
    await fetch(fake.baseUrl + `/api/v1/uploads/${created.id}/parts/1`, { method: "PUT", headers: { authorization: auth.authorization }, body: data as unknown as BodyInit });
    const ok = await complete();
    expect(ok.status).toBe(200);
    expect(ok.headers.get("idempotent-replay")).toBeNull();
  });
});

describe("r1 must-fix 4: every outbox and part answer is zod-checked", () => {
  it("a captive-portal 200 (text/html) on the note POST keeps the item (retried, not deleted)", async () => {
    const { client } = makeClient(fake);
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "x" });
    await respondOnce("POST /api/v1/frag/sessions/*/notes", "<html>captive portal</html>");
    expect(await client.outbox.flush()).toMatchObject({ sent: 0, remaining: 1, blocked: "network" });
    expect((await client.outbox.list())[0]).toMatchObject({ state: "pending", attempts: 1 });
    expect(await client.outbox.flush()).toMatchObject({ sent: 1, remaining: 0 });
  });

  it("a 200 with the wrong JSON on a part fails the upload with bad_response", async () => {
    await respondOnce("PUT /api/v1/uploads/*/parts/1", { nope: true });
    const { client } = makeClient(fake, { retries: 0 });
    await expect(uploadFile(client, { name: "a", mime: "x/y", data: makeBytes(1000) })).rejects.toMatchObject({ code: "bad_response" });
  });
});

describe("r1 should-fix 5: transient 4xx (408, 429) are retried", () => {
  it.each([429, 408])("the event stream reconnects after a %i", async (status) => {
    await fake.ctl.fail("GET /api/v1/events", status, 1);
    const clock = manualClock();
    const { client } = makeClient(fake, { clock });
    const states: string[] = [];
    const unsub = client.events.subscribe(() => undefined, { onState: (s) => states.push(s) });
    await clock.release();
    await until(() => states.includes("open"));
    expect(states).not.toContain("closed");
    expect(clock.slept).toEqual([1000]);
    unsub();
  });

  it("request retries a 429 and waits at least Retry-After", async () => {
    let n = 0;
    const clock = instantClock();
    const client = createClient({
      baseUrl: "http://netting.test",
      token: TOKEN,
      storage: createMemoryStorage(),
      clock,
      random: () => 1,
      retries: 2,
      fetch: async () =>
        ++n === 1
          ? new Response(JSON.stringify({ code: "rate_limited", message: "slow down" }), { status: 429, headers: { "retry-after": "5" } })
          : new Response(JSON.stringify({ items: [], nextCursor: null }), { status: 200 }),
    });
    await client.nodes();
    expect(clock.slept).toEqual([5000]);
  });
});

describe("r1 should-fix 6: stop() then start() keeps replaying", () => {
  it("an item blocked by a 503 is still sent after stop(); start() in the same tick", async () => {
    const clock = manualClock();
    const { client } = makeClient(fake, { clock });
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "x" });
    await fake.ctl.fail("POST /api/v1/frag/sessions/*/notes", 503, 1);
    client.outbox.start();
    await until(() => clock.pending() === 1); // sleeping after the blocked pass
    client.outbox.stop();
    client.outbox.start();
    await client.outbox.idle();
    expect(client.outbox.pendingCount).toBe(0);
    expect((await fake.ctl.effects()).filter((e) => e.kind === "note")).toHaveLength(1);
    client.outbox.stop();
  });
});

describe("r1 nits: SSE parser and revoke", () => {
  it("drops a leading BOM and ends a trailing lone CR at the end of the stream", () => {
    const parse = createSseParser();
    expect(parse("\uFEFFid: 1\revent: x\rdata: {}\r\r")).toEqual([]);
    expect(parse("", true)).toEqual([{ id: "1", event: "x", data: "{}" }]);
  });

  it("the cache is wiped when the token is revoked", async () => {
    const { client } = makeClient(fake);
    await client.nodes();
    expect(await client.cache.getJson("nodes")).toBeDefined();
    await fake.ctl.revoke();
    await expect(client.clips()).rejects.toMatchObject({ status: 401 });
    await vi.waitFor(async () => expect(await client.cache.getJson("nodes")).toBeUndefined());
  });
});

describe("r1 nit 15: openapi.yaml required lists match the zod schemas", () => {
  const yaml = readFileSync(new URL("../../netting-api/openapi.yaml", import.meta.url), "utf8");
  const required = (name: string) => {
    const block = yaml.split(new RegExp(`^ {4}${name}:\\s*$`, "m"))[1]?.split(/^ {4}\S/m)[0] ?? "";
    const m = /^ {6}required: \[([^\]]*)\]/m.exec(block);
    return m ? m[1].split(",").map((s) => s.trim()).sort() : [];
  };
  type Obj = { shape: Record<string, { safeParse(v: unknown): { success: boolean } }> };
  it.each(["Device", "NodeStatus", "FileEntry", "Clip", "FragSession", "FragItem", "MobilePort", "Health", "ApiError"])("%s", (name) => {
    const shape = (api as unknown as Record<string, Obj>)[name].shape;
    const zodRequired = Object.keys(shape).filter((k) => !shape[k].safeParse(undefined).success || k === "relay").sort();
    expect(required(name)).toEqual(zodRequired);
  });
});
