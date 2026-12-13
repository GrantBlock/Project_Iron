// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T2: the Agent client's states (connecting -> connected -> unreachable -> connected), with a fake fetch and against the
// fake core and Agent (test/fakes) with Node's own fetch.
import { afterEach, describe, expect, it, vi } from "vitest";
import { start as startAgent } from "../../test/fakes/fakeAgent";
import { start as startCore } from "../../test/fakes/fakeCore";
import { agentAddress, createAgentClient, type FetchLike, type NettingState } from "./agentClient";

const status = (coreReachable: boolean) => ({
  agentVersion: "0.1.0",
  device: { id: "dev-1", name: "pc-1", os: "windows", agentVersion: "0.1.0", lastSeen: "2026-12-12T10:00:00.000Z", online: true },
  tailnetUp: true,
  coreReachable,
});

/** A fetch whose /v1/status answers `answer()` and whose /v1/events never sends anything. */
function fakeFetch(answer: () => unknown | Error): FetchLike {
  return async (url, init) => {
    if (url.endsWith("/v1/events")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({}),
        body: {
          getReader: () => ({
            read: () =>
              new Promise((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))),
            cancel: async () => undefined,
          }),
        },
      };
    }
    const a = answer();
    if (a instanceof Error) throw a;
    return { ok: true, status: 200, json: async () => a, body: null };
  };
}

describe("agentAddress", () => {
  it("accepts loopback http only", () => {
    expect(agentAddress("http://127.0.0.1:3800/")).toBe("http://127.0.0.1:3800");
    expect(agentAddress("http://localhost:3800")).toBe("http://localhost:3800");
    for (const bad of [undefined, null, "", "https://127.0.0.1:3800", "http://example.com:3800", "http://u:p@127.0.0.1:1", "x"]) expect(agentAddress(bad)).toBeUndefined();
  });
});

describe("createAgentClient (fake fetch)", () => {
  afterEach(() => vi.useRealTimers());

  it("is connecting first, connected on coreReachable true, unreachable on false or no answer; polls every 2 s", async () => {
    vi.useFakeTimers();
    let next: unknown | Error = status(true);
    const client = createAgentClient({ fetch: fakeFetch(() => next), agentUrl: "http://127.0.0.1:1/" });
    const seen: NettingState[] = [];
    client.onStatus((s) => seen.push(s));
    expect(client.status()).toEqual({ state: "connecting", coreReachable: false });
    client.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(client.status()).toEqual({ state: "connected", coreReachable: true });
    next = status(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(client.status()).toEqual({ state: "unreachable", coreReachable: false });
    next = status(true);
    await vi.advanceTimersByTimeAsync(2000);
    next = new Error("ECONNREFUSED");
    await vi.advanceTimersByTimeAsync(2000);
    next = { not: "a status" };
    await vi.advanceTimersByTimeAsync(2000);
    expect(seen.map((s) => s.state)).toEqual(["connected", "unreachable", "connected", "unreachable"]);
    for (const s of seen) expect(Object.keys(s).sort()).toEqual(["coreReachable", "state"]);
    client.stop();
    next = status(true);
    await vi.advanceTimersByTimeAsync(4000);
    expect(client.status().state).toBe("unreachable");
  });

  it("counts a status call that hangs past the timeout as no answer", async () => {
    vi.useFakeTimers();
    const hanging: FetchLike = (url, init) =>
      url.endsWith("/v1/status")
        ? new Promise((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))
        : fakeFetch(() => status(true))(url, init);
    const client = createAgentClient({ fetch: hanging, agentUrl: "http://127.0.0.1:1" });
    client.start();
    await vi.advanceTimersByTimeAsync(1499);
    expect(client.status().state).toBe("connecting");
    await vi.advanceTimersByTimeAsync(2);
    expect(client.status().state).toBe("unreachable");
    client.stop();
  });

  it("onStatus returns an unsubscribe; one listener's error does not stop the others", async () => {
    vi.useFakeTimers();
    const client = createAgentClient({ fetch: fakeFetch(() => status(true)), agentUrl: "http://127.0.0.1:1" });
    const a: string[] = [];
    const off = client.onStatus(() => a.push("a"));
    client.onStatus(() => {
      throw new Error("listener bug");
    });
    const b: string[] = [];
    client.onStatus(() => b.push("b"));
    off();
    client.start();
    await vi.advanceTimersByTimeAsync(0);
    expect([a, b]).toEqual([[], ["b"]]);
    client.stop();
  });
});

describe("createAgentClient (overlap and backoff)", () => {
  afterEach(() => vi.useRealTimers());

  it("a slow older status answer never overwrites a newer one", async () => {
    vi.useFakeTimers();
    const pending: ((v: unknown) => void)[] = [];
    const slow: FetchLike = (url, init) =>
      url.endsWith("/v1/status")
        ? new Promise((resolve) => pending.push((body) => resolve({ ok: true, status: 200, json: async () => body, body: null })))
        : fakeFetch(() => status(true))(url, init);
    const client = createAgentClient({ fetch: slow, agentUrl: "http://127.0.0.1:1", timeoutMs: 60_000 });
    client.start(); // call 1 (the poll)
    const second = client.refresh(); // call 2
    await vi.advanceTimersByTimeAsync(0);
    expect(pending).toHaveLength(2);
    pending[1]!(status(false)); // the newer answer: unreachable
    await second;
    expect(client.status().state).toBe("unreachable");
    pending[0]!(status(true)); // the older one comes late: ignored
    await vi.advanceTimersByTimeAsync(0);
    expect(client.status().state).toBe("unreachable");
    client.stop();
  });

  it("reopens a failing event stream after 1, 2, 4, 8, 8 s", async () => {
    vi.useFakeTimers();
    const opened: number[] = [];
    const start = Date.now();
    const failing: FetchLike = async (url, init) => {
      if (url.endsWith("/v1/events")) {
        opened.push(Date.now() - start);
        throw new Error("ECONNREFUSED");
      }
      return fakeFetch(() => status(true))(url, init);
    };
    const client = createAgentClient({ fetch: failing, agentUrl: "http://127.0.0.1:1" });
    client.start();
    await vi.advanceTimersByTimeAsync(24_000);
    client.stop();
    const gaps = opened.slice(1).map((t, i) => t - opened[i]!);
    expect(gaps).toEqual([1000, 2000, 4000, 8000, 8000]);
  });
});

describe("createAgentClient against the fakes", () => {
  it("connected with the fakes; unreachable within 5 s of core.stop(); connected within 5 s of core.start(); unreachable when the Agent stops", async () => {
    const core = await startCore({});
    const agent = await startAgent({ coreUrl: core.url });
    const client = createAgentClient({ fetch: (u, i) => fetch(u, i) as ReturnType<FetchLike>, agentUrl: agent.url });
    const wait = async (want: string, ms = 5000) => {
      const end = Date.now() + ms;
      while (client.status().state !== want) {
        if (Date.now() > end) throw new Error(`still ${client.status().state}, wanted ${want}`);
        await new Promise((r) => setTimeout(r, 50));
      }
    };
    try {
      client.start();
      await wait("connected");
      let t = Date.now();
      await core.stop();
      await wait("unreachable");
      expect(Date.now() - t).toBeLessThan(5000);
      t = Date.now();
      await core.start();
      await wait("connected");
      expect(Date.now() - t).toBeLessThan(5000);
      await agent.stop();
      await wait("unreachable");
      await agent.start();
      await wait("connected");
    } finally {
      client.stop();
      await agent.stop();
      await core.stop();
    }
  }, 20000);
});

describe("item.changed (T3)", () => {
  it("reports every core fs.changed the Agent relays, with its path, to onItemChanged listeners", async () => {
    const core = await startCore({});
    const agent = await startAgent({ coreUrl: core.url });
    const client = createAgentClient({ fetch: (u, i) => fetch(u, i) as ReturnType<FetchLike>, agentUrl: agent.url });
    const seen: (string | undefined)[] = [];
    const off = client.onItemChanged((p) => seen.push(p));
    try {
      client.start();
      const end = Date.now() + 5000;
      while (client.status().state !== "connected" && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
      await new Promise((r) => setTimeout(r, 300)); // the event stream is open
      await fetch(`${core.url}/v1/fs/mkdir`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "/T3-unit" }) });
      while (!seen.includes("/T3-unit") && Date.now() < end + 5000) await new Promise((r) => setTimeout(r, 50));
      expect(seen).toContain("/T3-unit");
      off();
      const n = seen.length;
      await fetch(`${core.url}/v1/fs/mkdir`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "/T3-unit2" }) });
      await new Promise((r) => setTimeout(r, 300));
      expect(seen).toHaveLength(n);
    } finally {
      client.stop();
      await agent.stop();
      await core.stop();
    }
  }, 20000);
});
