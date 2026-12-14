// @vitest-environment node
import { inspect } from "node:util";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, createMemoryStorage, uploadFile } from "@hoard/netting-client";
import { hits, makeBytes, makeClient, startFake, TOKEN, type Fake } from "./helpers";
import { nodeStatus } from "../../netting-api/test/fixtures";

// H2: auth. Bearer token, never in a URL / log / error message; 401 and 403 are never retried; 401 -> `revoked`.
let fake: Fake;
beforeAll(async () => {
  fake = await startFake();
});
afterAll(() => fake.close());
beforeEach(() => fake.ctl.reset());

describe("H2 token handling", () => {
  it("sends Authorization: Bearer <token> and never puts the token in any URL the fake logs", async () => {
    const { client } = makeClient(fake, { retries: 2 });
    await client.health();
    await client.nodes();
    await client.clips();
    await client.sessions();
    await client.ports();
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "hi" });
    await client.outbox.enqueue("clip", { type: "text", body: "copied" });
    await client.outbox.flush();
    await uploadFile(client, { name: "a.bin", mime: "application/octet-stream", data: makeBytes(5000) });
    const got: string[] = [];
    const unsub = client.events.subscribe((e) => got.push(e.id), {});
    await fake.ctl.emit("node.status", nodeStatus);
    await vi.waitFor(() => expect(got.length).toBe(1), { timeout: 5000 });
    unsub();

    const log = await fake.ctl.log();
    expect(log.length).toBeGreaterThan(10);
    for (const e of log) {
      expect(e.url, e.url).not.toContain(TOKEN);
      expect(e.url, e.url).not.toContain(encodeURIComponent(TOKEN));
      expect(e.url.toLowerCase(), e.url).not.toMatch(/token=|access_token|authorization=|bearer/);
      expect(e.headers["authorization"], `${e.method} ${e.url}`).toBe(`Bearer ${TOKEN}`);
    }
  });

  it("keeps the token out of storage (cache and outbox dumps)", async () => {
    const { client, storage } = makeClient(fake);
    await client.nodes();
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "hi" });
    await client.outbox.flush();
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "pending" });
    const dump = JSON.stringify(storage.dump());
    expect(dump.length).toBeGreaterThan(10);
    expect(dump).not.toContain(TOKEN);
  });

  it("never leaks the token in thrown errors (message, string, stack, inspect, own properties)", async () => {
    const errors: unknown[] = [];
    const grab = async (p: Promise<unknown>) => p.catch((e) => errors.push(e));
    const { client } = makeClient(fake);

    await fake.ctl.fail("GET /api/v1/nodes", 401);
    await grab(client.nodes());
    await fake.ctl.reset();
    await fake.ctl.fail("GET /api/v1/nodes", 503);
    await grab(makeClient(fake).client.nodes());
    await fake.ctl.drop("GET /api/v1/nodes");
    await grab(makeClient(fake).client.nodes());
    await fake.ctl.respond("GET /api/v1/nodes", { items: [{ id: 1 }], nextCursor: null });
    await grab(makeClient(fake).client.nodes());
    // A fetch whose own error message carries the request headers, URL and token (worst case for a leak).
    const nasty = createClient({
      baseUrl: "http://netting.test",
      token: TOKEN,
      storage: createMemoryStorage(),
      retries: 0,
      fetch: async (url: unknown, init?: { headers?: unknown }) => {
        const err = new Error(`request to ${String(url)} failed: ${JSON.stringify(init?.headers)} Bearer ${TOKEN}`);
        (err as Error & { cause?: unknown }).cause = new Error(`inner ${TOKEN}`);
        throw err;
      },
    });
    await grab(nasty.nodes());
    // The outbox keeps and reports failures too: nothing it exposes may carry the token.
    await nasty.outbox.enqueue("note", { sessionId: "sess-1", body: "x" });
    const flushed = await nasty.outbox.flush();
    expect(flushed.blocked).toBe("network");
    expect(JSON.stringify([flushed, await nasty.outbox.list()])).not.toContain(TOKEN);

    expect(errors.length).toBeGreaterThanOrEqual(4);
    for (const e of errors) {
      const err = e as Error;
      const views = [
        String(err?.message),
        String(err),
        String(err?.stack),
        inspect(err, { depth: 10 }),
        JSON.stringify(err, Object.getOwnPropertyNames(err ?? {})),
      ];
      for (const v of views) expect(v).not.toContain(TOKEN);
    }
  });
});

describe("H2 401 and 403 are never retried", () => {
  it.each([
    ["a forced 401", async () => fake.ctl.fail("GET /api/v1/nodes", 401, 100)],
    ["a revoked token", async () => fake.ctl.revoke()],
  ])("%s: the fake sees exactly 1 request, `revoked` fires once", async (_n, arrange) => {
    await arrange();
    const { client, clock } = makeClient(fake, { retries: 5 });
    const fired = vi.fn();
    client.revoked.subscribe(fired);
    await expect(client.nodes()).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    const log = await fake.ctl.log();
    expect(hits(log, "GET", /\/api\/v1\/nodes$/)).toHaveLength(1);
    expect((await fake.ctl.auth()).failures).toBe(1);
    expect(clock.slept).toEqual([]); // no backoff sleep: it did not even plan a retry
    expect(client.revoked.value).toBe(true);
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it("a 403 is not retried either, and does not fire `revoked`", async () => {
    await fake.ctl.fail("GET /api/v1/nodes", 403, 100);
    const { client, clock } = makeClient(fake, { retries: 5 });
    const fired = vi.fn();
    client.revoked.subscribe(fired);
    await expect(client.nodes()).rejects.toMatchObject({ status: 403, code: "forbidden" });
    expect(hits(await fake.ctl.log(), "GET", /\/api\/v1\/nodes$/)).toHaveLength(1);
    expect((await fake.ctl.auth()).failures).toBe(1);
    expect(clock.slept).toEqual([]);
    expect(client.revoked.value).toBe(false);
    expect(fired).not.toHaveBeenCalled();
  });

  it("a 401 on POST is not retried and keeps the request in the outbox", async () => {
    await fake.ctl.fail("POST /api/v1/frag/sessions/*/notes", 401, 100);
    const { client } = makeClient(fake, { retries: 5 });
    await client.outbox.enqueue("note", { sessionId: "sess-1", body: "x" });
    const r = await client.outbox.flush();
    expect(r).toMatchObject({ sent: 0, remaining: 1, blocked: "auth" });
    expect(hits(await fake.ctl.log(), "POST", /\/notes$/)).toHaveLength(1);
    expect(client.revoked.value).toBe(true);
    expect(client.outbox.pendingCount).toBe(1);
  });

  it("other 4xx (404) are not retried", async () => {
    await fake.ctl.fail("GET /api/v1/nodes", 404, 100);
    const { client } = makeClient(fake, { retries: 5 });
    await expect(client.nodes()).rejects.toMatchObject({ status: 404 });
    expect(hits(await fake.ctl.log(), "GET", /\/api\/v1\/nodes$/)).toHaveLength(1);
    expect(client.revoked.value).toBe(false);
  });

  it("after `revoked` the client sends nothing more until setToken(); setToken clears the signal", async () => {
    await fake.ctl.revoke();
    const { client } = makeClient(fake, { retries: 2 });
    await expect(client.nodes()).rejects.toMatchObject({ status: 401 });
    const before = (await fake.ctl.log()).length;
    await expect(client.nodes()).rejects.toMatchObject({ code: "revoked" });
    await expect(client.health()).rejects.toMatchObject({ code: "revoked" });
    expect((await fake.ctl.log()).length).toBe(before);

    await fake.ctl.reset(); // fake accepts TOKEN again
    client.setToken(TOKEN);
    expect(client.revoked.value).toBe(false);
    const ok = await client.nodes();
    expect(ok.data.items.length).toBeGreaterThan(0);
  });
});

describe("H2 retry of other failures", () => {
  it("502/503/504 and dropped connections are retried with backoff (1 s, then 2 s) until they succeed", async () => {
    await fake.ctl.fail("GET /api/v1/nodes", 503, 1);
    await fake.ctl.drop("GET /api/v1/nodes", "before", 1);
    const { client, clock } = makeClient(fake, { retries: 3 });
    const r = await client.nodes();
    expect(r.fromCache).toBe(false);
    expect(hits(await fake.ctl.log(), "GET", /\/api\/v1\/nodes$/)).toHaveLength(3);
    expect(clock.slept).toEqual([1000, 2000]);
  });

  it("gives up after `retries` and throws network_error / the server's error", async () => {
    await fake.ctl.drop("GET /api/v1/nodes", "before", 50);
    const { client } = makeClient(fake, { retries: 2 });
    await expect(client.nodes()).rejects.toMatchObject({ code: "network_error", status: 0 });
    expect(hits(await fake.ctl.log(), "GET", /\/api\/v1\/nodes$/)).toHaveLength(3);
  });
});

describe("H2 zod rejects malformed server responses", () => {
  it("a node list with the wrong shape throws bad_response (and is not cached)", async () => {
    await fake.ctl.respond("GET /api/v1/nodes", { items: [{ id: "x" }], nextCursor: null });
    const { client } = makeClient(fake);
    await expect(client.nodes()).rejects.toMatchObject({ code: "bad_response" });
    await fake.ctl.reset();
    // Nothing malformed was kept: with the network down the call fails instead of serving the bad data.
    await fake.ctl.drop("GET /api/v1/nodes", "before", 10);
    await expect(client.nodes()).rejects.toMatchObject({ code: "network_error" });
  });

  it("health with a wrong type throws bad_response", async () => {
    await fake.ctl.respond("GET /api/v1/health", { ok: true, version: "1", uptimeS: "soon", diskFreeBytes: 1, relay: null, path: "direct" });
    const { client } = makeClient(fake);
    await expect(client.health()).rejects.toMatchObject({ code: "bad_response" });
  });

  it("a non-JSON body throws bad_response", async () => {
    await fake.ctl.respond("GET /api/v1/health", "<html>captive portal</html>");
    const { client } = makeClient(fake);
    await expect(client.health()).rejects.toMatchObject({ code: "bad_response" });
  });

  it("an error body that is not { code, message } still throws a NettingError with the status", async () => {
    await fake.ctl.respond("GET /api/v1/nodes", { oops: true }, 500);
    const { client } = makeClient(fake);
    await expect(client.nodes()).rejects.toMatchObject({ status: 500 });
  });
});
