// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Cache, createMemoryStorage, DEFAULT_MAX_BODY_BYTES } from "@hoard/netting-client";
import { hits, instantClock, makeBytes, makeClient, startFake, type Fake } from "./helpers";

// H2: read-through cache stamped "as of"; file bodies LRU (default 100 MB, OPEN-13 A); storage adapter in memory in tests.
let fake: Fake;
beforeAll(async () => {
  fake = await startFake();
});
afterAll(() => fake.close());
beforeEach(() => fake.ctl.reset());

describe("H2 Cache (unit)", () => {
  it("the default body limit is 100 MB", () => {
    expect(DEFAULT_MAX_BODY_BYTES).toBe(100 * 1024 * 1024);
  });

  it("stamps entries with the clock's time (as of)", async () => {
    const clock = instantClock();
    clock.set(5000);
    const cache = new Cache({ storage: createMemoryStorage(), clock });
    await cache.putJson("status", { a: 1 });
    expect(await cache.getJson("status")).toEqual({ data: { a: 1 }, asOf: 5000 });
    clock.set(9000);
    await cache.putJson("status", { a: 2 });
    expect(await cache.getJson("status")).toEqual({ data: { a: 2 }, asOf: 9000 });
    expect(await cache.getJson("nothing")).toBeUndefined();
  });

  it("readThrough: network ok -> fresh and stamped; network error -> the cached copy with its old stamp", async () => {
    const clock = instantClock();
    clock.set(1000);
    const cache = new Cache({ storage: createMemoryStorage(), clock });
    const fresh = await cache.readThrough("k", async () => ({ n: 1 }));
    expect(fresh).toEqual({ data: { n: 1 }, asOf: 1000, fromCache: false });
    clock.set(8000);
    const offline = await cache.readThrough("k", async () => {
      throw Object.assign(new Error("down"), { code: "network_error", status: 0 });
    });
    expect(offline).toEqual({ data: { n: 1 }, asOf: 1000, fromCache: true });
    await expect(
      cache.readThrough("never-cached", async () => {
        throw Object.assign(new Error("down"), { code: "network_error", status: 0 });
      }),
    ).rejects.toMatchObject({ code: "network_error" });
  });

  it("readThrough never serves the cache for a 401 or 403 (rethrows)", async () => {
    const cache = new Cache({ storage: createMemoryStorage(), clock: instantClock() });
    await cache.putJson("k", { n: 1 });
    for (const status of [401, 403]) {
      await expect(
        cache.readThrough("k", async () => {
          throw Object.assign(new Error("no"), { code: "unauthorized", status });
        }),
      ).rejects.toMatchObject({ status });
    }
  });

  it("file bodies: LRU eviction past the limit (small injected limit), most recently used survives", async () => {
    const cache = new Cache({ storage: createMemoryStorage(), clock: instantClock(), maxBodyBytes: 1000 });
    await cache.putBody("a", makeBytes(400, 1));
    await cache.putBody("b", makeBytes(400, 2));
    expect(await cache.bodyBytes()).toBe(800);
    expect(await cache.getBody("a")).toBeDefined(); // touch a: b is now the least recently used
    await cache.putBody("c", makeBytes(400, 3)); // 1200 > 1000: evict b
    expect(await cache.getBody("b")).toBeUndefined();
    expect(await cache.getBody("a")).toEqual(makeBytes(400, 1));
    expect(await cache.getBody("c")).toEqual(makeBytes(400, 3));
    expect(await cache.bodyBytes()).toBe(800);
    await cache.putBody("d", makeBytes(900, 4)); // evicts a and c (oldest first) to fit
    expect(await cache.bodyBytes()).toBeLessThanOrEqual(1000);
    expect(await cache.getBody("d")).toBeDefined();
    expect(await cache.getBody("a")).toBeUndefined();
    expect(await cache.getBody("c")).toBeUndefined();
  });

  it("a body bigger than the whole limit is not stored and evicts nothing", async () => {
    const cache = new Cache({ storage: createMemoryStorage(), clock: instantClock(), maxBodyBytes: 1000 });
    await cache.putBody("a", makeBytes(400, 1));
    expect(await cache.putBody("huge", makeBytes(1001, 2))).toBe(false);
    expect(await cache.getBody("huge")).toBeUndefined();
    expect(await cache.getBody("a")).toBeDefined();
  });

  it("replacing a body does not double count; wipe() empties everything", async () => {
    const cache = new Cache({ storage: createMemoryStorage(), clock: instantClock(), maxBodyBytes: 1000 });
    await cache.putBody("a", makeBytes(600, 1));
    await cache.putBody("a", makeBytes(700, 2));
    expect(await cache.bodyBytes()).toBe(700);
    await cache.putJson("k", 1);
    await cache.wipe();
    expect(await cache.bodyBytes()).toBe(0);
    expect(await cache.getJson("k")).toBeUndefined();
    expect(await cache.getBody("a")).toBeUndefined();
  });

  it("survives a restart: a new Cache on the same storage sees entries and body sizes", async () => {
    const storage = createMemoryStorage();
    const a = new Cache({ storage, clock: instantClock(), maxBodyBytes: 1000 });
    await a.putJson("k", { v: 1 });
    await a.putBody("x", makeBytes(500, 1));
    const b = new Cache({ storage, clock: instantClock(), maxBodyBytes: 1000 });
    expect((await b.getJson("k"))?.data).toEqual({ v: 1 });
    expect(await b.bodyBytes()).toBe(500);
    await b.putBody("y", makeBytes(600, 2)); // must evict x: the new cache knew about it
    expect(await b.getBody("x")).toBeUndefined();
  });
});

describe("H2 client reads through the cache", () => {
  it("online: fresh, stamped; offline: the same data, fromCache, stamped with the earlier time; survives a restart", async () => {
    const clock = instantClock();
    clock.set(1_700_000_000_000);
    const a = makeClient(fake, { clock });
    const online = await a.client.nodes();
    expect(online).toMatchObject({ fromCache: false, asOf: 1_700_000_000_000 });
    expect(online.data.items.length).toBeGreaterThan(0);

    clock.set(1_700_000_500_000);
    await fake.ctl.drop("GET /api/v1/nodes", "before", 100);
    const offline = await a.client.nodes();
    expect(offline.fromCache).toBe(true);
    expect(offline.asOf).toBe(1_700_000_000_000);
    expect(offline.data).toEqual(online.data);

    // "Opens offline on cache": a brand new client on the same storage, server down.
    const b = makeClient(fake, { clock, storage: a.storage });
    const cold = await b.client.nodes();
    expect(cold).toMatchObject({ fromCache: true, asOf: 1_700_000_000_000 });
  });

  it("caches status, listings, clips, threads and ports (each readable offline with its stamp)", async () => {
    const clock = instantClock();
    clock.set(42_000);
    const a = makeClient(fake, { clock });
    await a.client.health();
    await a.client.nodes();
    await a.client.clips();
    await a.client.sessions();
    await a.client.ports();
    await fake.ctl.drop(undefined, "before", 1000);
    for (const call of ["health", "nodes", "clips", "sessions", "ports"] as const) {
      const r = await (a.client[call] as () => Promise<{ fromCache: boolean; asOf: number }>)();
      expect(r, call).toMatchObject({ fromCache: true, asOf: 42_000 });
    }
  });

  it("sends the cached ETag as If-None-Match and takes a 304 as 'still current' (stamp refreshed)", async () => {
    const clock = instantClock();
    clock.set(1000);
    const { client } = makeClient(fake, { clock });
    const first = await client.nodes();
    clock.set(9000);
    const second = await client.nodes();
    const reqs = hits(await fake.ctl.log(), "GET", /\/api\/v1\/nodes$/);
    expect(reqs[0].headers["if-none-match"]).toBeUndefined();
    expect(reqs[1].headers["if-none-match"]).toBeTruthy();
    expect(reqs[1].status).toBe(304);
    expect(second.data).toEqual(first.data);
    expect(second).toMatchObject({ fromCache: false, asOf: 9000 });
  });
});
