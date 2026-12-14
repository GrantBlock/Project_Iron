// SPDX-License-Identifier: AGPL-3.0-only
// NT12: GET /conflicts and the 5 rules (Burst SPEC "Conflicts", O7). Core imports Burst's B09 module by RELATIVE PATH, READ-ONLY (A):
//   products/burst/app/src/model/conflicts.ts (pure, type-only imports, no dependency). It is also the oracle here.
// Dec 2026 is CST (UTC-6): quiet hours 02:00-05:00 Central = 08:00-11:00Z; business hours 9:00 AM-9:00 PM Central = 15:00Z-03:00Z.
import { afterEach, describe, expect, it } from "vitest";
import { detectConflicts } from "../../../../burst/app/src/model/conflicts";
import { closeAll, ConflictSchema, getRun, items, NOW, runAgents, schedules, shortSchedule, seedRun, startSchedEnv, postEvent, type SEnv } from "./helpers";

afterEach(closeAll);
const conflicts = async (env: SEnv, q = "") => {
  const r = await env.call("GET", `/conflicts${q}`, { token: env.adminToken });
  expect(r.status, r.text).toBe(200);
  const l = items(r.body);
  for (const c of l) expect(ConflictSchema.safeParse(c).success, JSON.stringify(c)).toBe(true);
  return l as Array<{ id: string; rule: string; severity: string; runIds: string[]; window: { start: string; end: string } }>;
};
const rule = (l: any[], r: string) => l.filter((c) => c.rule === r);
const sorted = (a: string[]) => [...a].sort();

describe("rule 1: one heavy run per device (iron and claude-code are heavy), warning", () => {
  it("two heavy runs overlapping on one device conflict, window = their overlap; a netting-job overlapping does not; the same overlap on different devices does not", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "h1", { start: "2026-12-15T08:00:00Z", end: "2026-12-15T09:00:00Z", agentId: "irileth", deviceId: "server-pc" });
    await seedRun(env, "h2", { start: "2026-12-15T08:30:00Z", end: "2026-12-15T09:30:00Z", agentId: "claude-pc-1", deviceId: "server-pc" });
    await seedRun(env, "h3", { start: "2026-12-15T08:30:00Z", end: "2026-12-15T09:30:00Z", agentId: "lydia", deviceId: "cloud-1" });
    await seedRun(env, "j1", { start: "2026-12-15T08:15:00Z", end: "2026-12-15T08:45:00Z", agentId: "backup", deviceId: "server-pc" });
    const c = rule(await conflicts(env), "device-concurrency");
    expect(c).toHaveLength(1);
    expect(sorted(c[0].runIds)).toEqual(["h1", "h2"]);
    expect(c[0]).toMatchObject({ severity: "warning", window: { start: "2026-12-15T08:30:00Z", end: "2026-12-15T09:00:00Z" } });
  });
  it("back to back (end = next start) is not an overlap", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "b1", { start: "2026-12-15T08:00:00Z", end: "2026-12-15T09:00:00Z", agentId: "irileth", deviceId: "server-pc" });
    await seedRun(env, "b2", { start: "2026-12-15T09:00:00Z", end: "2026-12-15T10:00:00Z", agentId: "claude-pc-1", deviceId: "server-pc" });
    expect(rule(await conflicts(env), "device-concurrency")).toEqual([]);
  });
});

describe("rule 2: 75% of a Claude account's 5 h window (180 run-minute budget (A): strictly over 135 min), warning", () => {
  it("three 60-minute runs of account team-a inside 5 h (180 min) conflict; two (120 min) on team-b do not", async () => {
    const env = await startSchedEnv();
    // different devices so rule 1 stays quiet
    await seedRun(env, "a1", { start: "2026-12-15T08:00:00Z", end: "2026-12-15T09:00:00Z", agentId: "irileth", deviceId: "d1", account: "team-a" });
    await seedRun(env, "a2", { start: "2026-12-15T09:15:00Z", end: "2026-12-15T10:15:00Z", agentId: "lydia", deviceId: "d2", account: "team-a" });
    await seedRun(env, "a3", { start: "2026-12-15T10:30:00Z", end: "2026-12-15T11:30:00Z", agentId: "irileth", deviceId: "d3", account: "team-a" });
    await seedRun(env, "t1", { start: "2026-12-15T08:00:00Z", end: "2026-12-15T09:00:00Z", agentId: "irileth", deviceId: "d4", account: "team-b" });
    await seedRun(env, "t2", { start: "2026-12-15T09:15:00Z", end: "2026-12-15T10:15:00Z", agentId: "lydia", deviceId: "d5", account: "team-b" });
    const c = rule(await conflicts(env), "account-budget");
    expect(c).toHaveLength(1);
    expect(sorted(c[0].runIds)).toEqual(["a1", "a2", "a3"]);
    expect(c[0].severity).toBe("warning");
  });
  it("the account comes from the run, else from its schedule", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "s1", { start: "2026-12-15T08:00:00Z", end: "2026-12-15T09:00:00Z", agentId: "irileth", deviceId: "d1", scheduleId: "s-irileth" }); // team-a via schedule
    await seedRun(env, "s2", { start: "2026-12-15T09:15:00Z", end: "2026-12-15T10:15:00Z", agentId: "irileth", deviceId: "d2", scheduleId: "s-irileth" });
    await seedRun(env, "s3", { start: "2026-12-15T10:30:00Z", end: "2026-12-15T11:30:00Z", agentId: "irileth", deviceId: "d3", scheduleId: "s-irileth" });
    expect(rule(await conflicts(env), "account-budget")).toHaveLength(1);
  });
});

describe("rule 3: same repo branch written by two runs, error", () => {
  it("two overlapping runs on collide/run conflict even on different devices; different branches do not", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "w1", { start: "2026-12-15T08:00:00Z", end: "2026-12-15T09:00:00Z", agentId: "irileth", deviceId: "d1", branch: "collide/run" });
    await seedRun(env, "w2", { start: "2026-12-15T08:30:00Z", end: "2026-12-15T09:30:00Z", agentId: "lydia", deviceId: "d2", branch: "collide/run" });
    await seedRun(env, "w3", { start: "2026-12-15T08:30:00Z", end: "2026-12-15T09:30:00Z", agentId: "lydia", deviceId: "d3", branch: "burst/run" });
    const c = rule(await conflicts(env), "branch-write");
    expect(c).toHaveLength(1);
    expect(sorted(c[0].runIds)).toEqual(["w1", "w2"]);
    expect(c[0].severity).toBe("error");
  });
});

describe("rule 4: business hours 9:00 AM - 9:00 PM Central (and personal events marked busy), info", () => {
  const at = async (start: string, end: string) => {
    const env = await startSchedEnv();
    await seedRun(env, "bh", { start, end, agentId: "irileth", deviceId: "server-pc" });
    return rule(await conflicts(env), "busy-or-business-hours");
  };
  it("a run starting at 9:00 AM Central (15:00Z) is flagged; 8:59 AM (14:59Z) is not", async () => {
    const c = await at("2026-12-15T15:00:00Z", "2026-12-15T15:30:00Z");
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ severity: "info", runIds: ["bh"] });
    expect(await at("2026-12-15T14:59:00Z", "2026-12-15T15:30:00Z")).toEqual([]);
  });
  it("8:59 PM Central (02:59Z next day) is flagged; 9:00 PM (03:00Z) is not; 3 AM is not", async () => {
    expect(await at("2026-12-16T02:59:00Z", "2026-12-16T03:30:00Z")).toHaveLength(1);
    expect(await at("2026-12-16T03:00:00Z", "2026-12-16T03:30:00Z")).toEqual([]);
    expect(await at("2026-12-15T09:00:00Z", "2026-12-15T09:30:00Z")).toEqual([]);
  });
  it("follows DST: 9:00 AM Central in July is 14:00Z, not 15:00Z", async () => {
    const env = await startSchedEnv({ now: "2027-07-10T00:00:00Z" });
    await seedRun(env, "sum", { start: "2027-07-08T13:59:00Z", end: "2027-07-08T14:30:00Z", agentId: "irileth", deviceId: "server-pc" });
    await seedRun(env, "sum2", { start: "2027-07-08T14:00:00Z", end: "2027-07-08T14:30:00Z", agentId: "lydia", deviceId: "cloud-1" });
    const c = rule(await conflicts(env), "busy-or-business-hours");
    expect(c.map((x) => x.runIds[0])).toEqual(["sum2"]);
  });
});

describe("rule 5: missed, or running past 2x the expected duration, error", () => {
  it("a run whose status becomes missed is flagged", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "m1", { start: "2026-12-15T10:44:00Z", agentId: "lydia", deviceId: "cloud-1", status: "queued" });
    await postEvent(env, { runId: "m1", seq: 2, ts: "2026-12-15T11:00:00Z", type: "status", payload: { status: "missed" } });
    const c = rule(await conflicts(env), "missed-or-overrun");
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ severity: "error", runIds: ["m1"] });
  });
  it("running past 2x expected: schedule 10 min, started 40 min before now (core clock) is flagged; 15 min before is not; after it ends it is not", async () => {
    const env = await startSchedEnv({ seedSchedules: [...schedules, shortSchedule] });
    await seedRun(env, "o1", { start: "2026-12-16T14:50:00Z", agentId: "irileth", deviceId: "d1", scheduleId: "s-short" }); // now 15:30 -> 40 min
    await seedRun(env, "o2", { start: "2026-12-16T15:15:00Z", agentId: "lydia", deviceId: "d2", scheduleId: "s-short" }); // 15 min
    const c = rule(await conflicts(env), "missed-or-overrun");
    expect(c.map((x) => x.runIds[0])).toEqual(["o1"]);
    await postEvent(env, { runId: "o1", seq: 3, ts: NOW, type: "ended", payload: { status: "succeeded" } });
    expect(rule(await conflicts(env), "missed-or-overrun")).toEqual([]);
  });
});

describe("GET /conflicts", () => {
  async function busyWeek() {
    const env = await startSchedEnv();
    await seedRun(env, "x1", { start: "2026-12-15T08:00:00Z", end: "2026-12-15T09:00:00Z", agentId: "irileth", deviceId: "server-pc", branch: "collide/run" });
    await seedRun(env, "x2", { start: "2026-12-15T08:30:00Z", end: "2026-12-15T09:30:00Z", agentId: "claude-pc-1", deviceId: "server-pc", branch: "collide/run" });
    await seedRun(env, "x3", { start: "2026-12-18T16:00:00Z", end: "2026-12-18T16:30:00Z", agentId: "lydia", deviceId: "cloud-1" });
    return env;
  }
  it("matches Burst's B09 engine over the same runs, agents and schedules at the core clock (same rule ids, ids, windows, severities)", async () => {
    const env = await busyWeek();
    const runs = items((await env.call("GET", "/runs", { token: env.adminToken })).body);
    const want = detectConflicts(runs, { devices: [], agents: runAgents as any, schedules: schedules as any, now: NOW });
    const got = await conflicts(env);
    expect(got.length).toBeGreaterThanOrEqual(3);
    expect(got).toEqual(want);
    expect(new Set(got.map((c) => c.severity))).toEqual(new Set(["warning", "error", "info"]));
  });
  it("from/to keep the conflicts whose window overlaps [from, to); a bad date is 400", async () => {
    const env = await busyWeek();
    const all = await conflicts(env);
    expect((await conflicts(env, "?from=2026-12-15T00:00:00Z&to=2026-12-16T00:00:00Z")).map((c) => c.rule).sort()).toEqual(all.filter((c) => c.window.start < "2026-12-16").map((c) => c.rule).sort());
    expect(await conflicts(env, "?from=2027-01-01T00:00:00Z&to=2027-02-01T00:00:00Z")).toEqual([]);
    expect((await env.call("GET", "/conflicts?from=soon", { token: env.adminToken })).status).toBe(400);
  });
  it("ids are stable between calls and conflicts are not stored: a run that ends early removes its overlap", async () => {
    const env = await busyWeek();
    const a = await conflicts(env), b = await conflicts(env);
    expect(b.map((c) => c.id)).toEqual(a.map((c) => c.id));
    await postEvent(env, { runId: "x1", seq: 5, ts: "2026-12-15T08:20:00Z", type: "ended", payload: { status: "failed" } });
    expect(rule(await conflicts(env), "device-concurrency")).toEqual([]);
    expect((await getRun(env, "x1")).body.endedAt).toBe("2026-12-15T08:20:00Z");
  });
});
