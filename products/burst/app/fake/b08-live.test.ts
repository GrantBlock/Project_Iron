// SPDX-License-Identifier: AGPL-3.0-only
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { startFake } from "./server";

// B08 acceptance (Lydia): the fake's WS /api/live and GET /api/runs?since=. See e2e/CONTRACT-B08.md.
// Uses Node's global WebSocket (Node 22+); no `ws` client import needed in the test.

let fake: { url: string; close(): Promise<void> | void };
const auth = { Authorization: "Bearer test-token" };
const T1 = "2026-12-16T15:05:00Z";

beforeAll(async () => { fake = await startFake(); });
afterAll(async () => { await fake.close(); });
beforeEach(async () => { await fetch(`${fake.url}/__test/reset`, { method: "POST" }); });

const get = async (path: string) => (await fetch(`${fake.url}${path}`, { headers: auth })).json() as Promise<any>;
const post = (body: unknown) =>
  fetch(`${fake.url}/api/run-events`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify(body) });

function connect(token = "test-token") {
  const ws = new WebSocket(`${fake.url.replace(/^http/, "ws")}/api/live?token=${token}`);
  const messages: any[] = [];
  ws.addEventListener("message", (e) => { try { messages.push(JSON.parse(String(e.data))); } catch { /* ignore */ } });
  const opened = new Promise<void>((res, rej) => { ws.addEventListener("open", () => res()); ws.addEventListener("error", () => rej(new Error("ws error"))); });
  return { ws, messages, opened };
}
const until = async (fn: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!fn() && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
  return fn();
};

test("a live client gets {topic:'runs', run} after POST /api/run-events", async () => {
  const runs = await get("/api/runs");
  const run = runs.find((r: any) => r.status === "running") ?? runs[0];
  const { ws, messages, opened } = connect();
  await opened;
  const other = runs.find((r: any) => r.id !== run.id);
  const res = await post({ runId: run.id, seq: 5000, ts: T1, type: "status", payload: { status: "succeeded" } });
  expect(res.ok).toBe(true);
  expect(await until(() => messages.some((m) => m.topic === "runs" && m.run?.id === run.id))).toBe(true);
  const msg = messages.find((m) => m.topic === "runs" && m.run?.id === run.id);
  expect(msg.run.status).toBe("succeeded");
  expect(messages.some((m) => m.topic === "runs" && m.run?.id === other.id)).toBe(false);
  ws.close();
});

test("the socket needs the token", async () => {
  const { ws, opened } = connect("wrong");
  const outcome = await Promise.race([
    opened.then(() => "open", () => "refused"),
    new Promise<string>((r) => ws.addEventListener("close", () => r("refused"))),
    new Promise<string>((r) => setTimeout(() => r("timeout"), 3000)),
  ]);
  expect(outcome).toBe("refused");
});

test("GET /api/runs?since= returns runs updated since then", async () => {
  await fetch(`${fake.url}/__test/clock`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ now: T1 }) });
  const all = await get("/api/runs");
  const run = all.find((r: any) => r.status === "planned") ?? all[0];
  await post({ runId: run.id, seq: 5001, ts: T1, type: "status", payload: { status: "running" } });
  const since = await get(`/api/runs?since=${encodeURIComponent("2026-12-16T15:01:00Z")}`);
  expect(since.map((r: any) => r.id)).toContain(run.id);
  expect(since.length).toBeLessThan(all.length);
  expect(since.find((r: any) => r.id === run.id).status).toBe("running");
  const later = await get(`/api/runs?since=${encodeURIComponent("2026-12-16T15:30:00Z")}`);
  expect(later.map((r: any) => r.id)).not.toContain(run.id);
});
