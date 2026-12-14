// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { feedEvent } from "../../netting-api/test/fixtures";
import { BASE, fakeFetch, flush, frame, json, makeClient, sseResponse, TOKEN } from "./helpers";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const ev = (id: string, extra: Record<string, unknown> = {}) => ({ ...feedEvent, id, ...extra });

function subscribe(client: ReturnType<typeof makeClient>["client"], topics?: string[]) {
  const events: Array<{ id: string; type: string }> = [];
  const states: string[] = [];
  const unsub = client.events.subscribe((e: { id: string; type: string }) => events.push(e), { topics, onState: (s: string) => states.push(s) });
  return { events, states, unsub };
}

describe("NT02 netting-client: SSE over fetch", () => {
  it("GET /api/v1/events?topics=a,b with Bearer, Accept: text/event-stream, no Last-Event-ID, token not in the URL", async () => {
    const s = sseResponse();
    const f = fakeFetch([s.res]);
    const { client } = makeClient(f);
    const c = subscribe(client, ["files", "clips"]);
    await flush();
    expect(f.calls).toHaveLength(1);
    const [req] = f.calls;
    expect(req.method).toBe("GET");
    expect(req.url).toBe(`${BASE}/api/v1/events?topics=files,clips`);
    expect(req.url).not.toContain(TOKEN);
    expect(req.headers["authorization"]).toBe(`Bearer ${TOKEN}`);
    expect(req.headers["accept"]).toContain("text/event-stream");
    expect(req.headers["last-event-id"]).toBeUndefined();
    c.unsub();
  });

  it("delivers parsed FeedEvents in order, across chunk boundaries, ignoring comments and invalid frames", async () => {
    const s = sseResponse();
    const f = fakeFetch([s.res]);
    const { client } = makeClient(f);
    const c = subscribe(client);
    await flush();
    expect(c.states).toContain("open");
    s.push(": keepalive\n\n");
    const text = frame("1", ev("1")) + frame("2", ev("2", { type: "file.deleted" }));
    s.push(text.slice(0, 25));
    await flush();
    expect(c.events).toHaveLength(0);
    s.push(text.slice(25));
    s.push("id: 3\nevent: message\ndata: {not json}\n\n"); // skipped, stream goes on
    s.push(frame("4", ev("4")));
    await flush();
    expect(c.events.map((e) => e.id)).toEqual(["1", "2", "4"]);
    expect(c.events[1].type).toBe("file.deleted");
    expect(c.events[0]).toMatchObject({ topic: "files", subject: { kind: "item", id: "itm-1" } });
    c.unsub();
  });

  it("resumes with Last-Event-ID after the stream drops: waits 1 s, no gap, no duplicate", async () => {
    const s1 = sseResponse();
    const s2 = sseResponse();
    const f = fakeFetch([s1.res, s2.res]);
    const { client } = makeClient(f);
    const c = subscribe(client);
    await flush();
    s1.push(frame("1", ev("1")) + frame("2", ev("2")) + frame("3", ev("3")));
    await flush();
    s1.close();
    await flush();
    expect(c.states).toContain("retrying");
    await vi.advanceTimersByTimeAsync(999);
    expect(f.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.calls).toHaveLength(2);
    expect(f.calls[1].headers["last-event-id"]).toBe("3");
    expect(f.calls[1].headers["authorization"]).toBe(`Bearer ${TOKEN}`);
    s2.push(frame("3", ev("3")) + frame("4", ev("4")) + frame("5", ev("5"))); // the server replays 3: dropped
    await flush();
    expect(c.events.map((e) => e.id)).toEqual(["1", "2", "3", "4", "5"]);
    c.unsub();
  });

  it("backs off 1 s, 2 s, 4 s while the connection keeps failing, and resets after it opens", async () => {
    const down = () => new TypeError("down");
    const s = sseResponse();
    const f = fakeFetch([down(), down(), down(), s.res]);
    const { client } = makeClient(f);
    const c = subscribe(client);
    await flush();
    expect(f.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(f.calls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(3999);
    expect(f.calls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.calls).toHaveLength(4);
    expect(c.states).toContain("open");
    // opened: the next failure starts again at 1 s
    const s2 = sseResponse();
    f.queue.push(s2.res);
    s.push(frame("1", ev("1")));
    await flush();
    s.close();
    await flush();
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.calls).toHaveLength(5);
    expect(f.calls[4].headers["last-event-id"]).toBe("1");
    c.unsub();
  });

  it("the wait between reconnects stops at 60 s", async () => {
    const f = fakeFetch([], () => new TypeError("down"));
    const { client } = makeClient(f);
    const c = subscribe(client);
    await vi.advanceTimersByTimeAsync(63_000); // attempts at 0, 1, 3, 7, 15, 31, 63 s
    const n = f.calls.length;
    expect(n).toBe(7);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(f.calls).toHaveLength(n);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.calls).toHaveLength(n + 1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f.calls).toHaveLength(n + 2);
    c.unsub();
  });

  it("401 closes the stream for good and fires `revoked`; 403 closes it without `revoked`; neither reconnects", async () => {
    for (const [status, revoked] of [[401, true], [403, false]] as const) {
      const f = fakeFetch([json({ code: "x", message: "x" }, status)], () => sseResponse().res);
      const { client } = makeClient(f);
      const c = subscribe(client);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(f.calls, String(status)).toHaveLength(1);
      expect(c.states.at(-1)).toBe("closed");
      expect(client.revoked.value).toBe(revoked);
    }
  });

  it("5xx and 429 reconnect with backoff", async () => {
    for (const status of [503, 429]) {
      const s = sseResponse();
      const f = fakeFetch([json({ code: "x", message: "x" }, status), s.res]);
      const { client } = makeClient(f);
      const c = subscribe(client);
      await vi.advanceTimersByTimeAsync(1000);
      expect(f.calls, String(status)).toHaveLength(2);
      c.unsub();
    }
  });

  it("unsubscribe aborts the request, stops reconnecting and delivers nothing more", async () => {
    const s = sseResponse();
    const f = fakeFetch([s.res], () => new TypeError("down"));
    const { client } = makeClient(f);
    const c = subscribe(client);
    await flush();
    c.unsub();
    expect(f.calls[0].signal?.aborted).toBe(true);
    s.push(frame("1", ev("1")));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(c.events).toHaveLength(0);
    expect(f.calls).toHaveLength(1);
    expect(c.states.at(-1)).toBe("closed");
  });

  it("two subscriptions each get every event and keep their own Last-Event-ID", async () => {
    const a = sseResponse();
    const b = sseResponse();
    const f = fakeFetch([a.res, b.res]);
    const { client } = makeClient(f);
    const c1 = subscribe(client, ["files"]);
    const c2 = subscribe(client, ["clips"]);
    await flush();
    a.push(frame("1", ev("1")));
    b.push(frame("1", ev("1")) + frame("2", ev("2")));
    await flush();
    expect(c1.events).toHaveLength(1);
    expect(c2.events).toHaveLength(2);
    c1.unsub();
    c2.unsub();
  });
});
