// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backoffDelay, createClient, createMemoryStorage } from "@hoard/netting-client";
import { TOKEN } from "./helpers";

// H2: network errors back off exponentially with jitter, 1 s -> 60 s cap (SPEC Connection model 2).
// backoffDelay(attempt, random): attempt starts at 0; ceil = min(60000, 1000 * 2^attempt);
// delay = ceil * (0.5 + 0.5 * random()), so random() = 1 gives the ceiling and random() = 0 half of it.
describe("H2 backoffDelay", () => {
  it("with random() = 1 the sequence is 1,2,4,8,16,32,60,60 s", () => {
    const seq = [0, 1, 2, 3, 4, 5, 6, 7, 8, 20].map((a) => backoffDelay(a, () => 1));
    expect(seq).toEqual([1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000, 60000]);
  });
  it("with random() = 0 it is half the ceiling (jitter lowers, never raises)", () => {
    const seq = [0, 1, 2, 3, 4, 5, 6, 7].map((a) => backoffDelay(a, () => 0));
    expect(seq).toEqual([500, 1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  });
  it("stays within [ceil/2, ceil], never above 60 s, and is finite for huge attempts", () => {
    for (let attempt = 0; attempt < 40; attempt++) {
      const ceil = Math.min(60000, 1000 * 2 ** attempt);
      for (const r of [0, 0.1, 0.25, 0.5, 0.75, 0.999, 1]) {
        const d = backoffDelay(attempt, () => r);
        expect(d).toBeGreaterThanOrEqual(ceil / 2);
        expect(d).toBeLessThanOrEqual(ceil);
        expect(d).toBeLessThanOrEqual(60000);
      }
    }
    expect(backoffDelay(100000, () => 1)).toBe(60000);
    expect(Number.isFinite(backoffDelay(Number.MAX_SAFE_INTEGER, () => 0.3))).toBe(true);
  });
  it("is non-decreasing in the attempt for a fixed random", () => {
    let prev = 0;
    for (let a = 0; a < 15; a++) {
      const d = backoffDelay(a, () => 0.37);
      expect(d).toBeGreaterThanOrEqual(prev);
      prev = d;
    }
  });
  it("uses the injected random (different random, different delay)", () => {
    expect(backoffDelay(3, () => 0.2)).not.toBe(backoffDelay(3, () => 0.9));
  });
});

describe("H2 client request backoff (fake timers, mock fetch)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T10:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  async function run(random: () => number, retries: number) {
    const times: number[] = [];
    const fetchMock = vi.fn(async () => {
      times.push(Date.now());
      throw new TypeError("fetch failed");
    });
    const client = createClient({ baseUrl: "http://netting.test", token: TOKEN, fetch: fetchMock, storage: createMemoryStorage(), random, retries });
    const result = client.nodes().then(
      () => null,
      (e: unknown) => e as { code?: string; status?: number },
    );
    return { times, fetchMock, result };
  }

  it("waits 1 s, then 2 s, then 4 s between attempts (no early retry)", async () => {
    const { fetchMock, result } = await run(() => 1, 3);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(3999);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetchMock).toHaveBeenCalledTimes(4); // retries: 3 means 1 try + 3 retries
    const err = await result;
    expect(err).toMatchObject({ code: "network_error", status: 0 });
  });

  it("gaps between attempts cap at 60 s (random = 1)", async () => {
    const { times, result } = await run(() => 1, 8);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await result;
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    expect(gaps).toEqual([1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000]);
  });

  it("jitter is applied from the injected random (random = 0 halves each gap)", async () => {
    const { times, result } = await run(() => 0, 8);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await result;
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    expect(gaps).toEqual([500, 1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  });

  it("an attempt that succeeds ends the waiting (second try is the last)", async () => {
    let n = 0;
    const fetchMock = vi.fn(async () => {
      if (++n === 1) throw new TypeError("fetch failed");
      return new Response(JSON.stringify({ items: [], nextCursor: null }), { status: 200, headers: { "content-type": "application/json" } });
    });
    const client = createClient({ baseUrl: "http://netting.test", token: TOKEN, fetch: fetchMock, storage: createMemoryStorage(), random: () => 1, retries: 3 });
    const p = client.nodes();
    await vi.advanceTimersByTimeAsync(1000);
    const r = await p;
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(r.data.items).toEqual([]);
  });
});
