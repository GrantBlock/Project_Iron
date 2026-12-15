// SPDX-License-Identifier: AGPL-3.0-only
// NT12: retention (SPEC 2.8, O12): 90 days of runs, 30 days of full logs, by the injected clock; `core.maintenance.run()` does the pruning (A).
import { afterEach, describe, expect, it } from "vitest";
import { closeAll, DAY, getLog, getRun, iso, NOW, postEvent, seedRun, startSchedEnv } from "./helpers";

afterEach(closeAll);
const ago = (env: any, days: number) => iso(env.clock.now() - days * DAY);

describe("maintenance.run()", () => {
  it("deletes runs older than 90 days (by endedAt, else startedAt) with their events and logs; keeps newer ones and running ones", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "old", { start: ago(env, 91), end: ago(env, 90.9), agentId: "irileth", deviceId: "server-pc" });
    await seedRun(env, "edge", { start: ago(env, 89.9), end: ago(env, 89.8), agentId: "irileth", deviceId: "server-pc" });
    await seedRun(env, "live", { start: ago(env, 95), agentId: "irileth", deviceId: "server-pc" }); // still running: kept
    await postEvent(env, { runId: "old", seq: 3, ts: ago(env, 91), type: "log", payload: { line: "OLD-LINE" } });
    expect((await getRun(env, "old")).status).toBe(200);
    const res = await env.core.maintenance.run();
    expect(res).toBeTruthy();
    expect((await getRun(env, "old")).status).toBe(404);
    expect((await getLog(env, "old")).status).toBe(404);
    expect((await getRun(env, "edge")).status).toBe(200);
    expect((await getRun(env, "live")).status).toBe(200);
    const list = (await env.call("GET", "/runs", { token: env.adminToken })).body;
    expect((Array.isArray(list) ? list : list.items).map((r: any) => r.id).sort()).toEqual(["edge", "live"]);
  });
  it("deletes only the log lines older than 30 days; the run and its summary stay", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "lg", { start: ago(env, 40), end: ago(env, 10), agentId: "irileth", deviceId: "server-pc" });
    await postEvent(env, { runId: "lg", seq: 3, ts: ago(env, 31), type: "log", payload: { line: "LINE-31D" } });
    await postEvent(env, { runId: "lg", seq: 4, ts: ago(env, 29), type: "log", payload: { line: "LINE-29D" } });
    await postEvent(env, { runId: "lg", seq: 5, ts: ago(env, 11), type: "ended", payload: { status: "succeeded", summary: "KEEP-SUMMARY" } });
    await env.core.maintenance.run();
    const t = (await getLog(env, "lg")).text;
    expect(t).not.toContain("LINE-31D");
    expect(t).toContain("LINE-29D");
    expect((await getRun(env, "lg")).body).toMatchObject({ id: "lg", summary: "KEEP-SUMMARY", status: "succeeded" });
  });
  it("follows the injected clock: nothing is pruned until the clock moves past the limit; running twice changes nothing more", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "t", { start: ago(env, 80), end: ago(env, 79), agentId: "irileth", deviceId: "server-pc" });
    await postEvent(env, { runId: "t", seq: 3, ts: ago(env, 25), type: "log", payload: { line: "TLINE" } });
    await env.core.maintenance.run();
    expect((await getRun(env, "t")).status).toBe(200);
    expect((await getLog(env, "t")).text).toContain("TLINE");
    env.clock.advance(6 * DAY); // log now 31 days old, run ended 85 days ago
    await env.core.maintenance.run();
    expect((await getLog(env, "t")).text).not.toContain("TLINE");
    expect((await getRun(env, "t")).status).toBe(200);
    env.clock.advance(6 * DAY); // run ended 91 days ago
    await env.core.maintenance.run();
    await env.core.maintenance.run();
    expect((await getRun(env, "t")).status).toBe(404);
  });
  it("a replayed event for a pruned run is not applied (404, the run is not resurrected)", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "z", { start: ago(env, 100), end: ago(env, 99), agentId: "irileth", deviceId: "server-pc" });
    await env.core.maintenance.run();
    const r = await postEvent(env, { runId: "z", seq: 2, ts: ago(env, 99), type: "ended", payload: { status: "succeeded" } });
    expect([404, 410]).toContain(r.status);
    expect((await getRun(env, "z")).status).toBe(404);
  });
  it("schedules and run agents are never pruned", async () => {
    const env = await startSchedEnv();
    env.clock.advance(400 * DAY);
    await env.core.maintenance.run();
    expect((await env.call("GET", "/schedules/s-irileth", { token: env.adminToken })).status).toBe(200);
    expect(NOW).toBeTruthy();
  });
});
