// Shared helpers for the netting-client tests. Runs the real fake Netting server in-process on a free loopback port.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, vi } from "vitest";
import { createClient, createMemoryStorage } from "@hoard/netting-client";
import { createFake } from "../../../app/fake/server.mjs";

/** The one token the fake accepts by default (invented; matches FAKE_TOKEN in the fake). */
export const TOKEN = "hoard-fake-token-0001";

export type LogEntry = { n: number; method: string; url: string; headers: Record<string, string>; status: number | null };
export type Effect = { kind: string; id: string; idempotencyKey: string | null; body?: string };

export async function startFake() {
  const { handler } = createFake();
  const server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (path: string, body: unknown = {}) => {
    const res = await fetch(baseUrl + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return res.json();
  };
  const get = async (path: string) => (await fetch(baseUrl + path)).json();
  const ctl = {
    post,
    get,
    reset: () => post("/__fake/reset"),
    log: async (): Promise<LogEntry[]> => (await get("/__fake/log")).requests,
    effects: async (): Promise<Effect[]> => (await get("/__fake/effects")).changes,
    auth: async (): Promise<{ failures: number }> => get("/__fake/auth"),
    upload: async (id: string): Promise<{ id: string; size: number; parts: number[]; complete: boolean; sha256: string | null }> =>
      get(`/__fake/uploads/${id}`),
    /** Answer the next `times` matching requests with an error `{ code, message }`. `match` is "METHOD /api/v1/path" (`*` = one segment). */
    fail: (match: string | undefined, status: number, times = 1) => post("/__fake/fail", { match, status, times }),
    /** Cut the connection: before the server does anything, in the middle of the request body, or after applying it. */
    drop: (match: string | undefined, when: "before" | "mid-body" | "after-apply" = "before", times = 1) =>
      post("/__fake/drop", { match, when, times }),
    respond: (match: string, body: unknown, status = 200, times = 1000) => post("/__fake/respond", { match, status, body, times }),
    revoke: () => post("/__fake/revoke"),
    emit: async (type: string, data: unknown): Promise<string> => (await post("/__fake/events", { type, data })).id,
    dropEvents: () => post("/__fake/events/drop"),
    eventConfig: (cfg: { overlap?: number }) => post("/__fake/events/config", cfg),
  };
  return {
    baseUrl,
    ctl,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
export type Fake = Awaited<ReturnType<typeof startFake>>;

/** Count log entries by method and URL pattern. */
export const hits = (log: LogEntry[], method: string, re: RegExp) => log.filter((e) => e.method === method && re.test(e.url));
export const partNumbers = (log: LogEntry[]) =>
  hits(log, "PUT", /\/uploads\/[^/]+\/parts\/\d+$/).map((e) => Number(e.url.split("?")[0].split("/").pop()));

/** A clock whose sleep resolves at once and only records the requested delay. */
export function instantClock() {
  let t = 1_000_000;
  const slept: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      slept.push(ms);
      t += ms;
    },
    set: (v: number) => (t = v),
    slept,
  };
}

/** A clock whose sleeps wait until the test calls `release()` (one sleep at a time, oldest first). */
export function manualClock(start = 1_000_000) {
  let t = start;
  const waiters: Array<{ ms: number; resolve: () => void }> = [];
  const slept: number[] = [];
  return {
    now: () => t,
    sleep: (ms: number) =>
      new Promise<void>((resolve) => {
        slept.push(ms);
        waiters.push({ ms, resolve });
      }),
    slept,
    set: (v: number) => (t = v),
    pending: () => waiters.length,
    async release() {
      await vi.waitFor(() => expect(waiters.length).toBeGreaterThan(0), { timeout: 5000, interval: 5 });
      const w = waiters.shift()!;
      t += w.ms;
      w.resolve();
    },
  };
}

type Opts = Parameters<typeof createClient>[0];
export function makeClient(fake: Fake, o: Partial<Opts> & { clock?: unknown } = {}) {
  const clock = (o.clock as ReturnType<typeof instantClock>) ?? instantClock();
  const storage = o.storage ?? createMemoryStorage();
  const client = createClient({
    baseUrl: fake.baseUrl,
    token: TOKEN,
    fetch: (...a: Parameters<typeof fetch>) => fetch(...a),
    storage,
    random: () => 1, // jitter factor 1: delays equal their ceiling (1 s, 2 s, 4 s ...)
    retries: 0,
    ...o,
    clock,
  } as Opts);
  return { client, clock, storage: storage as ReturnType<typeof createMemoryStorage> };
}

/** Deterministic, non-repetitive bytes (so a SHA-256 mismatch would show). */
export function makeBytes(n: number, seed = 1) {
  const b = new Uint8Array(n);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    b[i] = x >>> 24;
  }
  return b;
}
export const sha256Hex = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

/** A small seeded PRNG for the soak. */
export function mulberry32(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
