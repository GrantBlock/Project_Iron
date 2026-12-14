// SPDX-License-Identifier: AGPL-3.0-only
// Coder unit tests (Hrongar) for B02 extras: integration call recording, CORS, fixture details for B07.
// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startFake } from "./server";
import { fixture } from "./fixture";

let url = "";
let close: () => Promise<void>;
const AUTH = { Authorization: "Bearer test-token", "content-type": "application/json" };

beforeAll(async () => {
  ({ url, close } = await startFake());
});
afterAll(() => close());

describe("integration calls", () => {
  it("records jolt/shatter/distill posts at /__test/calls and clears them on reset", async () => {
    await fetch(`${url}/__test/reset`, { method: "POST" });
    const r = await fetch(`${url}/api/integrations/jolt/open`, { method: "POST", headers: AUTH, body: JSON.stringify({ joltPath: "[jolt]/x" }) });
    expect(r.status).toBe(200);
    await fetch(`${url}/api/integrations/distill/append`, { method: "POST", headers: AUTH, body: JSON.stringify({ runId: "r", summary: "s" }) });
    await fetch(`${url}/api/runs`, { headers: AUTH }); // reads are not recorded
    const calls = await (await fetch(`${url}/__test/calls`)).json();
    expect(calls).toEqual([
      { path: "/api/integrations/jolt/open", body: { joltPath: "[jolt]/x" } },
      { path: "/api/integrations/distill/append", body: { runId: "r", summary: "s" } },
    ]);
    expect((await fetch(`${url}/api/integrations/shatter/open`, { method: "POST", body: "{}" })).status).toBe(401);
    await fetch(`${url}/__test/reset`, { method: "POST" });
    expect(await (await fetch(`${url}/__test/calls`)).json()).toEqual([]);
  });

  it("B08 part 2: /api answers carry the fake clock in x-netting-now (exposed to CORS pages)", async () => {
    await fetch(`${url}/__test/reset`, { method: "POST" });
    await fetch(`${url}/__test/clock`, { method: "POST", body: JSON.stringify({ now: "2026-12-16T15:00:00Z" }) });
    const r = await fetch(`${url}/api/runs`, { headers: AUTH });
    expect(r.headers.get("x-netting-now")).toBe("2026-12-16T15:00:00.000Z");
    expect(r.headers.get("access-control-expose-headers")).toContain("x-netting-now");
    expect((await fetch(`${url}/__test/clock`)).headers.get("x-netting-now")).toBeNull();
    await fetch(`${url}/__test/reset`, { method: "POST" });
  });

  it("rejects integration bodies that fail the zod contract (B07) and records nothing", async () => {
    await fetch(`${url}/__test/reset`, { method: "POST" });
    const post = (p: string, body: unknown) => fetch(`${url}${p}`, { method: "POST", headers: AUTH, body: JSON.stringify(body) });
    expect((await post("/api/integrations/jolt/open", {})).status).toBe(400);
    expect((await post("/api/integrations/jolt/open", { joltPath: "" })).status).toBe(400);
    expect((await post("/api/integrations/shatter/open", { sessionRef: 7 })).status).toBe(400);
    expect((await post("/api/integrations/distill/append", { runId: "r" })).status).toBe(400);
    expect((await post("/api/integrations/distill/append", { runId: "r", summary: "s", extra: 1 })).status).toBe(400);
    expect((await post("/api/integrations/other/open", { joltPath: "x" })).status).toBe(404);
    expect(await (await fetch(`${url}/__test/calls`)).json()).toEqual([]);
  });

  it("answers CORS preflight", async () => {
    const r = await fetch(`${url}/api/runs`, { method: "OPTIONS" });
    expect(r.status).toBe(204);
    expect(r.headers.get("access-control-allow-headers")).toContain("authorization");
  });
});

describe("fixture details for run detail (B07)", () => {
  const week = fixture.runs.filter((r) => {
    const s = Date.parse(r.startedAt ?? r.plannedStart ?? "");
    return s >= Date.parse("2026-12-14T06:00:00Z") && s < Date.parse("2026-12-21T06:00:00Z");
  });
  const iron = new Set(fixture.agents.filter((a) => a.kind === "iron").map((a) => a.id));

  it("has a failed iron run with schedule, log lines, outputs, sessionRef, github links and summary", () => {
    const r = week.find((x) => x.status === "failed" && iron.has(x.agentId) && x.scheduleId && x.outputs.length && x.sessionRef && x.links?.issue);
    expect(r).toBeDefined();
    expect(fixture.runEvents.filter((e) => e.runId === r!.id && e.type === "log").length).toBeGreaterThanOrEqual(3);
    for (const v of [r!.links!.issue, r!.links!.pullRequest]) expect(v).toMatch(/^https:\/\/github\.com\/grantblock\/project_iron\//);
    expect(r!.summary).toBeTruthy();
  });

  it("has a non-iron run with a summary", () => {
    expect(week.some((x) => !iron.has(x.agentId) && x.summary)).toBe(true);
  });
});

describe("review r1 fixes", () => {
  const runId = () => fixture.runs[0].id;

  it("rejects a status event whose payload.status is not a run status (400) and keeps the run valid", async () => {
    await fetch(`${url}/__test/reset`, { method: "POST" });
    const id = runId();
    const before = await (await fetch(`${url}/api/runs/${id}`, { headers: AUTH })).json();
    const ev = { runId: id, seq: 99999, ts: "2026-12-14T12:00:00Z", type: "status", payload: { status: "bogus" } };
    const r = await fetch(`${url}/api/run-events`, { method: "POST", headers: AUTH, body: JSON.stringify(ev) });
    expect(r.status).toBe(400);
    const after = await (await fetch(`${url}/api/runs/${id}`, { headers: AUTH })).json();
    expect(after.status).toBe(before.status);
    // Not recorded as seen: a valid event with the same seq is still applied.
    const ok = await fetch(`${url}/api/run-events`, { method: "POST", headers: AUTH, body: JSON.stringify({ ...ev, payload: { status: "cancelled" } }) });
    expect(await ok.json()).toEqual({ applied: true });
    expect((await (await fetch(`${url}/api/runs/${id}`, { headers: AUTH })).json()).status).toBe("cancelled");
    await fetch(`${url}/__test/reset`, { method: "POST" });
  });

  it("answers 413 to a body over 1 MB", async () => {
    const { request } = await import("node:http");
    const { MAX_BODY_BYTES } = await import("./server");
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(`${url}/__test/clock`, { method: "POST", headers: { "content-type": "application/json" } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on("error", reject);
      req.end(JSON.stringify({ now: "x".repeat(MAX_BODY_BYTES + 10) }));
    });
    expect(status).toBe(413);
    // The server still answers afterwards.
    expect((await fetch(`${url}/__test/clock`)).status).toBe(200);
  });

  it("answers 400 to a malformed % escape in an id", async () => {
    expect((await fetch(`${url}/api/runs/%E0%A4%A`, { headers: AUTH })).status).toBe(400);
    expect((await fetch(`${url}/api/runs/%E0%A4%A/log`, { headers: AUTH })).status).toBe(400);
    expect((await fetch(`${url}/api/schedules/%E0%A4%A`, { headers: AUTH })).status).toBe(400);
  });

  it("requires tail to be a positive integer", async () => {
    const id = runId();
    for (const t of ["-5", "0", "abc", "1.5"]) {
      expect((await fetch(`${url}/api/runs/${id}/log?tail=${t}`, { headers: AUTH })).status).toBe(400);
    }
    expect((await fetch(`${url}/api/runs/${id}/log?tail=1`, { headers: AUTH })).status).toBe(200);
  });

  it("answers 400 to an invalid status filter on /api/runs", async () => {
    expect((await fetch(`${url}/api/runs?status=bogus`, { headers: AUTH })).status).toBe(400);
    expect((await fetch(`${url}/api/runs?status=running`, { headers: AUTH })).status).toBe(200);
  });

  it("sends allow-origin on /api but not on /__test", async () => {
    expect((await fetch(`${url}/api/runs`, { headers: AUTH })).headers.get("access-control-allow-origin")).toBe("*");
    expect((await fetch(`${url}/__test/clock`)).headers.get("access-control-allow-origin")).toBeNull();
    const pre = await fetch(`${url}/__test/reset`, { method: "OPTIONS" });
    expect(pre.headers.get("access-control-allow-origin")).toBeNull();
  });
});
