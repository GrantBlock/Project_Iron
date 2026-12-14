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
