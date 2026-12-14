// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSharedStore } from "../src/store/shared";
import { StoreError } from "../src/store/types";

// T8 round 2 (Lydia, before the code): review r1 should-fix 4. Every request of the Shared adapter (except the long-lived change feed) is
// aborted after 10 s and then reads as `offline` (a half-open connection after a laptop wake or a tailnet change). Fake timers; the fetch is a
// stub that answers nothing and honours the abort signal, as a real fetch does. Contract: test/T8-CONTRACT.md "Round 2".
const abortable = (signal: AbortSignal | null | undefined, reject: (e: unknown) => void) => signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
const hang = (_url: unknown, init?: RequestInit) => new Promise<Response>((_, reject) => abortable(init?.signal, reject));
/** Headers arrive at once, the body never ends (until aborted). */
const stalledBody = (_url: unknown, init?: RequestInit) =>
  Promise.resolve(new Response(new ReadableStream({ start: (c) => abortable(init?.signal, (e) => c.error(e)) }), { status: 200, headers: { ETag: '"r1"' } }));

const mk = (fetch: typeof globalThis.fetch) => createSharedStore({ library: { id: "lib", root: "Shared/Plant" }, baseUrl: "http://host.invalid/api", credentials: { get: async () => "token" }, fetch });
/** Track whether a promise settled and how. */
const track = <T,>(p: Promise<T>) => {
  const s: { done: boolean; value?: T; error?: unknown } = { done: false };
  p.then((v) => ((s.done = true), (s.value = v)), (e) => ((s.done = true), (s.error = e)));
  return s;
};
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("T8 r2: the Shared adapter times requests out (10 s) and reads that as offline", () => {
  it("status() of a host that never answers is 'offline' after 10 s, not before 4 s", async () => {
    const s = track(mk(hang).status());
    await advance(4000);
    expect(s.done).toBe(false);
    await advance(7000);
    expect(s).toMatchObject({ done: true, value: "offline" });
  });

  it("read, list, write and create reject with StoreError 'offline' after 10 s", async () => {
    const store = mk(hang);
    const calls = {
      read: track(store.read("A.md")),
      list: track(store.list("")),
      write: track(store.write("A.md", new Uint8Array([1]), { baseRev: "r1" })),
      create: track(store.create("B.md", new Uint8Array([1]))),
    };
    await advance(11_000);
    for (const [name, c] of Object.entries(calls)) {
      expect(c.done, name).toBe(true);
      expect(c.error, name).toBeInstanceOf(StoreError);
      expect((c.error as StoreError).code, name).toBe("offline");
    }
  });

  it("a reply whose body stalls after the headers is cut off too (the timer runs until the body is read)", async () => {
    const r = track(mk(stalledBody).read("A.md"));
    await advance(4000);
    expect(r.done).toBe(false);
    await advance(7000);
    expect(r.done).toBe(true);
    expect((r.error as StoreError | undefined)?.code).toBe("offline");
  });

  it("a request that answers in time is untouched: no abort, the value is returned", async () => {
    const ok = (_u: unknown, init?: RequestInit) =>
      new Promise<Response>((resolve) => setTimeout(() => resolve(new Response(new Uint8Array([104, 105]), { status: 200, headers: { ETag: '"r9"' } })), 3000, init));
    const s = track(mk(ok).read("A.md"));
    await advance(3500);
    expect(s.done).toBe(true);
    expect(s.value).toMatchObject({ rev: "r9" });
    await advance(20_000);
    expect(s.error).toBeUndefined();
  });

  it("the change feed is not cut off: after 60 s the one /changes request is still open, never aborted, not repeated", async () => {
    const seen: { url: string; signal?: AbortSignal | null }[] = [];
    const feed = (url: unknown, init?: RequestInit) => {
      seen.push({ url: String(url), signal: init?.signal });
      const body = new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('event: ready\ndata: {"cursor":1}\n\n'));
          abortable(init?.signal, (e) => c.error(e));
        },
      });
      return Promise.resolve(new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } }));
    };
    const w = mk(feed).watch(() => undefined);
    await advance(100);
    await w.ready;
    await advance(60_000);
    const feeds = seen.filter((x) => x.url.includes("/changes"));
    expect(feeds).toHaveLength(1);
    expect(feeds[0].signal?.aborted).toBe(false);
    w.close();
  });
});
