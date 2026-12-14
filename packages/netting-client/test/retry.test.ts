// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeFetch, json, makeClient } from "./helpers";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const net = () => new TypeError("network down");
const caught = async (p: Promise<unknown>) => p.then(() => null, (e) => e as { status: number; code: string });

describe("NT02 netting-client: network backoff", () => {
  it("retries a network error after 1 s, 2 s, 4 s (jitter factor 1) and then returns the answer", async () => {
    const f = fakeFetch([net(), net(), net(), json({ ok: true })]);
    const { client } = makeClient(f, { retries: 3 });
    const p = client.request({ path: "/health", as: "json" });
    await vi.advanceTimersByTimeAsync(0);
    expect(f.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(f.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1999);
    expect(f.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.calls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(3999);
    expect(f.calls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.calls).toHaveLength(4);
    await expect(p).resolves.toEqual({ ok: true });
  });

  it("jitter: with the low end of the range the first wait is 500 ms", async () => {
    const f = fakeFetch([net(), json({ ok: true })]);
    const { client } = makeClient(f, { retries: 1, random: () => 0 });
    const p = client.request({ path: "/health", as: "json" });
    await vi.advanceTimersByTimeAsync(499);
    expect(f.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.calls).toHaveLength(2);
    await p;
  });

  it("the wait never exceeds 60 s however many retries", async () => {
    const f = fakeFetch([], () => net());
    const { client } = makeClient(f, { retries: 12 });
    const p = caught(client.request({ path: "/health", as: "json" }));
    // 1+2+4+8+16+32 = 63 s, then 60 s each: 12 retries finish within 63 + 6*60 s.
    await vi.advanceTimersByTimeAsync(63_000 + 6 * 60_000);
    const e = (await p)!;
    expect(f.calls).toHaveLength(13);
    expect(e.code).toBe("network_error");
    expect(e.status).toBe(0);
  });

  it("gives up after `retries` retries with network_error", async () => {
    const f = fakeFetch([], () => net());
    const { client } = makeClient(f, { retries: 2 });
    const p = caught(client.request({ path: "/health", as: "json" }));
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await p)!.code).toBe("network_error");
    expect(f.calls).toHaveLength(3);
  });

  it("retries 502, 503 and 504 the same way", async () => {
    for (const status of [502, 503, 504]) {
      const f = fakeFetch([json({ code: "x", message: "x" }, status), json({ ok: true })]);
      const { client } = makeClient(f, { retries: 1 });
      const p = client.request({ path: "/health", as: "json" });
      await vi.advanceTimersByTimeAsync(1000);
      await expect(p).resolves.toEqual({ ok: true });
      expect(f.calls).toHaveLength(2);
    }
  });

  it("never retries 400, 404, 409, 412, 413 or 421", async () => {
    for (const status of [400, 404, 409, 412, 413, 421]) {
      const f = fakeFetch([json({ code: "x", message: "x" }, status)], () => json({ ok: true }));
      const { client } = makeClient(f, { retries: 5 });
      const p = caught(client.request({ method: status === 412 ? "PUT" : "GET", path: "/files/itm-1", ifMatch: "3", as: "json" }));
      await vi.advanceTimersByTimeAsync(120_000);
      expect((await p)!.status).toBe(status);
      expect(f.calls, String(status)).toHaveLength(1);
    }
  });

  it("an aborted request stops waiting and does not retry", async () => {
    const f = fakeFetch([], () => net());
    const { client } = makeClient(f, { retries: 5 });
    const ac = new AbortController();
    const p = caught(client.request({ path: "/health", as: "json", signal: ac.signal }));
    await vi.advanceTimersByTimeAsync(10);
    ac.abort();
    await vi.advanceTimersByTimeAsync(120_000);
    await p;
    expect(f.calls.length).toBeLessThanOrEqual(2);
  });
});
