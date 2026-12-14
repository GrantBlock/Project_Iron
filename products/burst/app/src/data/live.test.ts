// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// B08 part 1 (Hrongar): the live client against the real fake, with Node's global WebSocket.
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { startFake } from "../../fake/server.ts";
import type { Run } from "../model/index.ts";
import { backoffMs, connectLive, type LiveClient, type LiveStatus } from "./live.ts";

let fake: { url: string; close(): Promise<void> };
let client: LiveClient | null = null;
const auth = { Authorization: "Bearer test-token" };
const T1 = "2026-12-16T15:05:00Z";

beforeAll(async () => { fake = await startFake(); });
afterAll(async () => { await fake.close(); });
beforeEach(async () => { await fetch(`${fake.url}/__test/reset`, { method: "POST" }); });
afterEach(() => { client?.close(); client = null; });

const until = async (fn: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!fn() && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  return fn();
};
const post = (runId: string, seq: number, status: string) =>
  fetch(`${fake.url}/api/run-events`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ runId, seq, ts: T1, type: "status", payload: { status } }),
  });
const runs = async () => (await (await fetch(`${fake.url}/api/runs`, { headers: auth })).json()) as Run[];

function start(extra: Partial<Parameters<typeof connectLive>[0]> = {}) {
  const got: Run[] = [];
  const statuses: LiveStatus[] = [];
  client = connectLive({ baseUrl: fake.url, token: "test-token", onRun: (r) => got.push(r), onStatus: (s) => statuses.push(s), ...extra });
  return { got, statuses };
}

test("backoff doubles from 0.5 s and caps at 10 s", () => {
  expect([0, 1, 2, 3, 4, 5, 6].map((a) => backoffMs(a))).toEqual([500, 1000, 2000, 4000, 8000, 10_000, 10_000]);
});

test("connects, reports connected, and passes run updates to the callback", async () => {
  const { got, statuses } = start();
  expect(await until(() => client!.status() === "connected")).toBe(true);
  expect(statuses).toEqual(["connected"]);
  const run = (await runs())[0];
  expect((await post(run.id, 6000, "failed")).ok).toBe(true);
  expect(await until(() => got.some((r) => r.id === run.id && r.status === "failed"))).toBe(true);
});

test("after a drop: reconnecting, then connected again, and back-fills events posted while down", async () => {
  await fetch(`${fake.url}/__test/clock`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ now: T1 }) });
  const { got, statuses } = start({ minDelayMs: 200 });
  expect(await until(() => client!.status() === "connected")).toBe(true);
  expect(client!.lastSeen()).toBe(new Date(T1).toISOString());
  expect((await fetch(`${fake.url}/__test/drop-live`, { method: "POST" })).ok).toBe(true);
  expect(await until(() => client!.status() === "reconnecting", 2000)).toBe(true);
  const run = (await runs()).find((r) => r.status !== "succeeded")!;
  await post(run.id, 6001, "succeeded"); // no client is connected: only the back-fill can deliver it
  expect(await until(() => client!.status() === "connected", 8000)).toBe(true);
  expect(statuses).toEqual(["connected", "reconnecting", "connected"]);
  expect(await until(() => got.some((r) => r.id === run.id && r.status === "succeeded"))).toBe(true);
  // The back-fill used `since`, so it is not the whole run list.
  expect(got.length).toBeLessThan((await runs()).length);
}, 15_000);

test("a refused socket (wrong token) keeps retrying with growing delays", async () => {
  start({ token: "wrong", minDelayMs: 50, maxDelayMs: 400 });
  expect(await until(() => client!.nextDelayMs() === 400, 3000)).toBe(true);
  expect(client!.status()).toBe("reconnecting");
});

const T2 = "2026-12-16T15:10:00Z";
const T3 = "2026-12-16T15:20:00Z";
const clock = (now: string) =>
  fetch(`${fake.url}/__test/clock`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ now }) });

test("a failed back-fill keeps `since`, is retried, and survives a second drop", async () => {
  await clock(T1);
  let failing = false;
  const sinces: (string | null)[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    sinces.push(url.searchParams.get("since"));
    if (failing) return new Response("down", { status: 503 });
    return fetch(input, init);
  };
  const { got } = start({ minDelayMs: 100, maxDelayMs: 300, fetchImpl });
  expect(await until(() => client!.status() === "connected")).toBe(true);
  expect(client!.lastSeen()).toBe(new Date(T1).toISOString());

  // First outage: an event lands while no client is connected; the back-fill after it fails.
  failing = true;
  await fetch(`${fake.url}/__test/drop-live`, { method: "POST" });
  expect(await until(() => client!.status() === "reconnecting", 2000)).toBe(true);
  const run = (await runs()).find((r) => r.status !== "succeeded")!;
  await post(run.id, 6002, "succeeded");
  await clock(T2); // the next hello says T2, but the gap before it is not covered yet
  expect(await until(() => client!.status() === "connected", 8000)).toBe(true);
  expect(await until(() => sinces.length >= 2)).toBe(true); // retried while connected
  expect(client!.lastSeen()).toBe(new Date(T1).toISOString());

  // Second outage, still failing: `since` must not have moved to T2.
  await fetch(`${fake.url}/__test/drop-live`, { method: "POST" });
  expect(await until(() => client!.status() === "reconnecting", 2000)).toBe(true);
  await clock(T3);
  const before = sinces.length;
  expect(await until(() => client!.status() === "connected", 8000)).toBe(true);
  expect(await until(() => sinces.length > before)).toBe(true);
  expect(client!.lastSeen()).toBe(new Date(T1).toISOString());
  expect(got.some((r) => r.id === run.id && r.status === "succeeded")).toBe(false);

  // The back-end recovers: the retried back-fill from T1 delivers the event, then `since` moves to this socket's hello.
  failing = false;
  expect(await until(() => got.some((r) => r.id === run.id && r.status === "succeeded"))).toBe(true);
  expect(new Set(sinces)).toEqual(new Set([new Date(T1).toISOString()]));
  expect(await until(() => client!.lastSeen() === new Date(T3).toISOString())).toBe(true);
}, 20_000);

test("with `since` from the initial load, the first open back-fills too", async () => {
  await clock(T1);
  const run = (await runs()).find((r) => r.status !== "succeeded")!;
  await post(run.id, 6003, "succeeded"); // after the caller's initial GET, before the socket opens
  const { got } = start({ since: T1 });
  expect(await until(() => got.some((r) => r.id === run.id && r.status === "succeeded"))).toBe(true);
  expect(got.length).toBeLessThan((await runs()).length);
});
