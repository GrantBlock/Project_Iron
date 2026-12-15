// SPDX-License-Identifier: AGPL-3.0-only
// NT12: Burst's A14 contract cases ported to core's /api/v1 (see TEST-CONTRACT.md "NT12"). Scope: schedules.
import { afterEach, describe, expect, it } from "vitest";
import { addUser, closeAll, getLog, getRun, items, NOW, OccurrenceSchema, pairDevice, postEvent, RunAgentSchema, RunSchema, ScheduleSchema, schedules, runAgents, seedRun, startSchedEnv } from "./helpers";

afterEach(closeAll);
const W = "from=2026-12-14T00:00:00Z&to=2026-12-21T00:00:00Z";

describe("auth and scope `schedules`", () => {
  it("every schedules call is 401 without a token", async () => {
    const env = await startSchedEnv();
    for (const [m, p] of [["GET", "/run-agents"], ["GET", "/schedules"], ["GET", "/schedules/s-irileth"], ["GET", `/occurrences?${W}`], ["GET", "/runs"], ["GET", "/runs/x"], ["GET", "/runs/x/log"], ["POST", "/run-events"], ["GET", "/conflicts"]]) {
      const r = await env.call(m, p, { body: m === "POST" ? {} : undefined });
      expect(r.status, `${m} ${p}`).toBe(401);
    }
  });
  it("a token without `schedules` (phone default) is 403 on reads and on POST /run-events; a pc token is allowed", async () => {
    const env = await startSchedEnv();
    const u = await addUser(env, "member-1");
    const phone = await pairDevice(env, u, { kind: "phone", name: "[phone-1]" });
    const pc = await pairDevice(env, u, { kind: "pc", name: "[pc-1]" });
    expect(phone.scopes).not.toContain("schedules");
    for (const p of ["/run-agents", "/schedules", `/occurrences?${W}`, "/runs", "/conflicts"]) {
      expect((await env.call("GET", p, { token: phone.token })).status, p).toBe(403);
      expect((await env.call("GET", p, { token: pc.token })).status, p).toBe(200);
    }
    expect((await postEvent(env, { runId: "x", seq: 1, ts: NOW, type: "log", payload: { line: "x" } }, phone.token)).status).toBe(403);
  });
});

describe("GET /run-agents, /schedules, /schedules/{id}", () => {
  it("lists the seeded run agents and schedules; every item parses as Burst's schema", async () => {
    const env = await startSchedEnv();
    const ra = items((await env.call("GET", "/run-agents", { token: env.adminToken })).body);
    expect(ra.map((a) => a.id).sort()).toEqual(runAgents.map((a) => a.id).sort());
    for (const a of ra) expect(RunAgentSchema.safeParse(a).success).toBe(true);
    const ss = items((await env.call("GET", "/schedules", { token: env.adminToken })).body);
    expect(ss.map((s) => s.id).sort()).toEqual(schedules.map((s) => s.id).sort());
    for (const s of ss) expect(ScheduleSchema.safeParse(s).success, s.id).toBe(true);
  });
  it("GET /schedules/{id}: 200 with the schedule, 404 for an unknown id", async () => {
    const env = await startSchedEnv();
    const r = await env.call("GET", "/schedules/s-irileth", { token: env.adminToken });
    expect(r.status).toBe(200);
    expect(ScheduleSchema.parse(r.body)).toMatchObject({ id: "s-irileth", cron: "44 4 * * *", tz: "America/Chicago", paused: false });
    const n = await env.call("GET", "/schedules/nope", { token: env.adminToken });
    expect(n.status).toBe(404);
    expect(Object.keys(n.body).sort()).toEqual(["code", "message"]);
  });
  it("is read only in Run 1: POST/PATCH/DELETE on /schedules are 404 or 405", async () => {
    const env = await startSchedEnv();
    for (const m of ["POST", "PATCH", "DELETE"]) expect([404, 405]).toContain((await env.call(m, "/schedules/s-irileth", { token: env.adminToken, body: m === "DELETE" ? undefined : {} })).status);
  });
});

describe("GET /runs and /runs/{id} (A14: every run is served and parses)", () => {
  async function withRuns() {
    const env = await startSchedEnv();
    await seedRun(env, "r1", { start: "2026-12-15T10:44:00Z", end: "2026-12-15T11:44:00Z", agentId: "irileth", deviceId: "server-pc", scheduleId: "s-irileth", account: "team-a" });
    await seedRun(env, "r2", { start: "2026-12-16T10:00:00Z", end: "2026-12-16T10:20:00Z", agentId: "lydia", deviceId: "cloud-1", endStatus: "failed" });
    await seedRun(env, "r3", { start: "2027-03-10T10:00:00Z", agentId: "backup", deviceId: "server-pc" });
    return env;
  }
  it("each run parses (logRef, outputs, scope defaulted by core) and carries the event data", async () => {
    const env = await withRuns();
    for (const [id, status, agent] of [["r1", "succeeded", "irileth"], ["r2", "failed", "lydia"], ["r3", "running", "backup"]]) {
      const r = await getRun(env, id);
      expect(r.status).toBe(200);
      expect(RunSchema.parse(r.body)).toMatchObject({ id, status, agentId: agent });
    }
    expect(RunSchema.parse((await getRun(env, "r1")).body)).toMatchObject({ startedAt: "2026-12-15T10:44:00Z", endedAt: "2026-12-15T11:44:00Z", durationMs: 3_600_000, scheduleId: "s-irileth", scope: "shared" });
    expect((await getRun(env, "nope")).status).toBe(404);
  });
  it("filters: agent, device, status, from (inclusive) / to (exclusive) on start, AND-combined; bad dates and statuses are 400", async () => {
    const env = await withRuns();
    const ids = async (q: string) => items((await env.call("GET", `/runs${q}`, { token: env.adminToken })).body).map((r) => r.id).sort();
    expect(await ids("")).toEqual(["r1", "r2", "r3"]);
    expect(await ids("?agent=lydia")).toEqual(["r2"]);
    expect(await ids("?device=server-pc")).toEqual(["r1", "r3"]);
    expect(await ids("?status=failed")).toEqual(["r2"]);
    expect(await ids("?agent=irileth&device=cloud-1")).toEqual([]);
    expect(await ids(`?${W}`)).toEqual(["r1", "r2"]);
    expect(await ids("?from=2026-12-15T10:44:00Z&to=2030-01-01T00:00:00Z")).toEqual(["r1", "r2", "r3"]);
    expect(await ids("?from=2020-01-01T00:00:00Z&to=2026-12-15T10:44:00Z")).toEqual([]);
    expect((await env.call("GET", "/runs?from=soon", { token: env.adminToken })).status).toBe(400);
    expect((await env.call("GET", "/runs?status=exploded", { token: env.adminToken })).status).toBe(400);
  });
  it("since= returns only runs changed at or after that time by the core clock (live back-fill)", async () => {
    const env = await withRuns();
    env.clock.advance(60_000);
    const since = new Date(env.clock.now()).toISOString();
    expect(items((await env.call("GET", `/runs?since=${since}`, { token: env.adminToken })).body)).toEqual([]);
    await postEvent(env, { runId: "r2", seq: 3, ts: since, type: "status", payload: { status: "succeeded" } });
    expect(items((await env.call("GET", `/runs?since=${since}`, { token: env.adminToken })).body).map((r) => r.id)).toEqual(["r2"]);
    expect((await env.call("GET", "/runs?since=soon", { token: env.adminToken })).status).toBe(400);
  });
  it("GET /runs/{id}/log?tail= returns the last N lines as text/plain; tail must be a positive integer", async () => {
    const env = await withRuns();
    for (let i = 0; i < 5; i++) await postEvent(env, { runId: "r3", seq: 10 + i, ts: NOW, type: "log", payload: { line: `TAILLINE-${i}` } });
    const two = await getLog(env, "r3", 2);
    expect(two.status).toBe(200);
    expect(two.text).toContain("TAILLINE-4");
    expect(two.text).toContain("TAILLINE-3");
    expect(two.text).not.toContain("TAILLINE-2");
    const all = await getLog(env, "r3");
    expect(all.text.split("\n").filter(Boolean)).toHaveLength(5);
    expect((await env.call("GET", "/runs/r3/log?tail=0", { token: env.adminToken })).status).toBe(400);
    expect((await env.call("GET", "/runs/r3/log?tail=abc", { token: env.adminToken })).status).toBe(400);
    expect((await getLog(env, "nope")).status).toBe(404);
  });
});

describe("A14: occurrences and run by id, the shapes Hoard loads", () => {
  it("GET /occurrences returns items with scheduleId, agentId, deviceId, plannedStart, plannedEnd; agent/device params are accepted", async () => {
    const env = await startSchedEnv();
    const r = await env.call("GET", `/occurrences?${W}`, { token: env.adminToken });
    expect(r.status).toBe(200);
    const occ = items(r.body);
    expect(occ.length).toBeGreaterThan(0);
    for (const o of occ) { expect(OccurrenceSchema.safeParse(o).success).toBe(true); expect(Date.parse(o.plannedEnd)).toBeGreaterThanOrEqual(Date.parse(o.plannedStart)); }
    expect((await env.call("GET", `/occurrences?${W}&agent=x&device=y`, { token: env.adminToken })).status).toBe(200);
  });
});

describe("persistence", () => {
  it("runs, logs and schedules survive close() and a new createCore on the same dataDir", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "keep", { start: "2026-12-15T10:44:00Z", end: "2026-12-15T11:00:00Z", agentId: "irileth", deviceId: "server-pc" });
    await postEvent(env, { runId: "keep", seq: 5, ts: NOW, type: "log", payload: { line: "PERSISTED-LINE" } });
    await env.core.close();
    const env2 = await startSchedEnv({ dataDir: env.dataDir, seed: false });
    // the bootstrap token differs per start; the data does not
    expect((await getRun(env2, "keep")).body).toMatchObject({ id: "keep", status: "succeeded" });
    expect((await getLog(env2, "keep")).text).toContain("PERSISTED-LINE");
    expect(items((await env2.call("GET", "/schedules", { token: env2.adminToken })).body).length).toBe(schedules.length);
  });
});
