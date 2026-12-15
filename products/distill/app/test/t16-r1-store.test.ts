// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSharedStore, REQUEST_TIMEOUT_MS } from "../src/store/shared";

// T16 review r1 must-fix 2b (Lydia, before the fix): an audio upload is not given up after the usual 10 s; the deadline scales with the size. A fake `fetch` answers after a fixed time and
// honours the abort signal, on fake timers. Other files keep the 10 s (the T8 review's rule).
const MB = 1024 * 1024;
let answers = 0;
function slowFetch(ms: number): typeof fetch {
  return ((_u: unknown, init?: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const t = setTimeout(() => {
        answers++;
        resolve(new Response(JSON.stringify({ rev: "r1" }), { status: 200, headers: { "Content-Type": "application/json" } }));
      }, ms);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(t);
        reject(new DOMException("aborted", "AbortError"));
      });
    })) as typeof fetch;
}
const store = (ms: number) =>
  createSharedStore({ library: { id: "s", root: "Shared/Plant" }, baseUrl: "http://host.invalid", credentials: { get: async () => "tok" }, fetch: slowFetch(ms) });

beforeEach(() => {
  answers = 0;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("the upload deadline of an audio file", () => {
  it("a 5 MB recording whose upload takes 25 s (more than the usual 10 s) is saved", async () => {
    const p = store(25_000).create("Handbook.assets/audio-2026-12-15-0930.webm", new Uint8Array(5 * MB));
    const result = p.then((r) => r, (e: unknown) => e);
    await vi.advanceTimersByTimeAsync(26_000);
    expect(await result).toEqual({ rev: "r1" });
    expect(answers).toBe(1);
  });
  it("an audio upload still gives up in the end: a host that never answers is offline after the scaled deadline, not before the 10 s and not never", async () => {
    const p = store(10 * 3_600_000).create("Handbook.assets/audio-2026-12-15-0930.m4a", new Uint8Array(5 * MB));
    const result = p.then(() => "saved", (e: { code?: string }) => e.code);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 1000);
    let settled = false;
    void result.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled, "still waiting after 11 s").toBe(false);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(await result).toBe("offline");
  });
  it("a note or any other file keeps the 10 s: the same slow host reads as offline (T8 review rule)", async () => {
    const p = store(25_000).create("Handbook.assets/photo.png", new Uint8Array(5 * MB));
    const result = p.then(() => "saved", (e: { code?: string }) => e.code);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 500);
    expect(await result).toBe("offline");
    const n = store(25_000).create("Note.md", new TextEncoder().encode("x"));
    const r2 = n.then(() => "saved", (e: { code?: string }) => e.code);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 500);
    expect(await r2).toBe("offline");
  });
});
