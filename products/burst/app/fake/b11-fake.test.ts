// SPDX-License-Identifier: AGPL-3.0-only
// Coder tests (Hrongar, B11): the fake's started/ended handling for the Claude Code hook.
// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { startFake } from "./server";

let fake: { url: string; close(): Promise<void> };
const H = { Authorization: "Bearer test-token", "content-type": "application/json" };
const post = (body: unknown) => fetch(`${fake.url}/api/run-events`, { method: "POST", headers: H, body: JSON.stringify(body) });
const getRun = (id: string) => fetch(`${fake.url}/api/runs/${id}`, { headers: H });

beforeAll(async () => { fake = await startFake(); });
afterAll(async () => { await fake.close(); });
beforeEach(async () => { await fetch(`${fake.url}/__test/reset`, { method: "POST" }); });

it("started for an unknown runId creates a manual Claude Code run that is running", async () => {
  const r = await post({ runId: "sess-new", seq: 1, ts: "2026-12-16T15:31:00Z", type: "started", payload: { status: "running" } });
  expect(await r.json()).toEqual({ applied: true });
  const run = await (await getRun("sess-new")).json();
  expect(run).toMatchObject({ id: "sess-new", agentId: "claude-pc-1", deviceId: "pc-1", trigger: "manual", status: "running", startedAt: "2026-12-16T15:31:00Z", sessionRef: "sess-new" });
});

it("ended sets the status and endedAt; an older started replayed later does not undo it", async () => {
  await post({ runId: "sess-e", seq: 1, ts: "2026-12-16T15:31:00Z", type: "started", payload: { status: "running" } });
  await post({ runId: "sess-e", seq: 2, ts: "2026-12-16T15:40:00Z", type: "ended", payload: { status: "succeeded" } });
  const run = await (await getRun("sess-e")).json();
  expect(run).toMatchObject({ status: "succeeded", endedAt: "2026-12-16T15:40:00Z" });
  await post({ runId: "sess-e", seq: 1, ts: "2026-12-16T15:31:00Z", type: "started", payload: { status: "running" } });
  expect((await (await getRun("sess-e")).json()).status).toBe("succeeded");
});

it("other event types for an unknown runId are still 404, and reset removes created runs", async () => {
  expect((await post({ runId: "sess-x", seq: 1, ts: "2026-12-16T15:31:00Z", type: "log", payload: { line: "x" } })).status).toBe(404);
  await post({ runId: "sess-y", seq: 1, ts: "2026-12-16T15:31:00Z", type: "started", payload: { status: "running" } });
  await fetch(`${fake.url}/__test/reset`, { method: "POST" });
  expect((await getRun("sess-y")).status).toBe(404);
});
