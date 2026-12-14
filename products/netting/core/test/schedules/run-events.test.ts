// SPDX-License-Identifier: AGPL-3.0-only
// NT12: POST /run-events (idempotent on (runId, seq), out-of-order seq) and the runs feed topic.
import { afterEach, describe, expect, it } from "vitest";
import { addUser, closeAll, drain, getLog, getRun, NOW, openStream, pairDevice, postEvent, RunSchema, ConflictSchema, seedRun, sleep, startSchedEnv } from "./helpers";

afterEach(closeAll);
const ev = (runId: string, seq: number, type: string, payload: Record<string, unknown> = {}, ts = NOW) => ({ runId, seq, ts, type, payload });
const start = { status: "running", agentId: "irileth", deviceId: "server-pc" };

describe("ingest", () => {
  it("started for an unknown run creates it from payload agentId/deviceId (trigger defaults to manual); 200 or 201 with applied:true", async () => {
    const env = await startSchedEnv();
    const r = await postEvent(env, ev("a1", 1, "started", start));
    expect([200, 201]).toContain(r.status);
    expect(r.body.applied).toBe(true);
    expect(RunSchema.parse((await getRun(env, "a1")).body)).toMatchObject({ id: "a1", status: "running", agentId: "irileth", deviceId: "server-pc", startedAt: NOW, trigger: "manual" });
  });
  it("a non-creating event (log, heartbeat, status, ended) for an unknown run is 404; nothing is created", async () => {
    const env = await startSchedEnv();
    for (const t of ["log", "heartbeat", "status", "ended"]) expect((await postEvent(env, ev("ghost", 1, t, { line: "x", status: "failed" }))).status, t).toBe(404);
    expect((await getRun(env, "ghost")).status).toBe(404);
  });
  it("a started event with an unknown agent, or without agentId/deviceId, is 400 or 404 or 422 and creates nothing", async () => {
    const env = await startSchedEnv();
    for (const p of [{ status: "running", agentId: "nobody", deviceId: "server-pc" }, { status: "running" }]) {
      expect([400, 404, 422]).toContain((await postEvent(env, ev("bad", 1, "started", p))).status);
    }
    expect((await getRun(env, "bad")).status).toBe(404);
  });
  it("invalid bodies are 400: seq not an integer, ts not ISO, type outside the enum, status event with a non-status", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "v", { start: NOW, agentId: "irileth", deviceId: "server-pc" });
    for (const b of [{ ...ev("v", 2, "log"), seq: "x" }, { ...ev("v", 2, "log"), seq: -1 }, { ...ev("v", 2, "log"), ts: "tomorrow" }, ev("v", 2, "boom"), ev("v", 2, "status", { status: "exploded" })]) {
      const r = await postEvent(env, b);
      expect(r.status, JSON.stringify(b)).toBe(400);
      expect(Object.keys(r.body).sort()).toEqual(["code", "message"]);
    }
  });
  it("a schedule-triggered run links its schedule and account through the payload (scheduleId, account, plannedStart, links.branch, sessionRef)", async () => {
    const env = await startSchedEnv();
    await postEvent(env, ev("L", 1, "started", { ...start, trigger: "schedule", scheduleId: "s-irileth", account: "team-a", plannedStart: "2026-12-16T10:44:00Z", links: { branch: "collide/run" }, sessionRef: "sess-1" }));
    expect((await getRun(env, "L")).body).toMatchObject({ scheduleId: "s-irileth", account: "team-a", plannedStart: "2026-12-16T10:44:00Z", links: { branch: "collide/run" }, sessionRef: "sess-1", trigger: "schedule" });
  });
  it("an output event adds an OutputRef; a summary in an ended payload is stored on the run", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "o", { start: NOW, agentId: "irileth", deviceId: "server-pc" });
    const out = { joltPath: "Shared/Burst/runs/2026-12-16/o/report.md", scope: "shared", kind: "report", bytes: 12, sha256: "a".repeat(64) };
    await postEvent(env, ev("o", 2, "output", out));
    await postEvent(env, ev("o", 3, "ended", { status: "succeeded", summary: "Plan written." }));
    const run = RunSchema.parse((await getRun(env, "o")).body);
    expect(run.outputs).toEqual([out]);
    expect(run.summary).toBe("Plan written.");
  });
});

describe("idempotent on (runId, seq)", () => {
  it("the same event twice: first applied:true, second applied:false, one log line, one run.updated", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "i", { start: NOW, agentId: "irileth", deviceId: "server-pc" });
    const s = await openStream(env.url, env.adminToken, "runs");
    expect(s.status).toBe(200);
    const e = ev("i", 9001, "log", { line: "IDEMPOTENT-LINE" });
    const r1 = await postEvent(env, e), r2 = await postEvent(env, e);
    expect(r1.status).toBeLessThan(300); expect(r2.status).toBeLessThan(300);
    expect(r1.body.applied).toBe(true); expect(r2.body.applied).toBe(false);
    expect((await getLog(env, "i", 200)).text.split("IDEMPOTENT-LINE").length - 1).toBe(1);
    const frames = (await drain(s, 400)).filter((f) => f.event === "run.updated" && f.data?.subject?.id === "i");
    expect(frames).toHaveLength(1);
  });
  it("the same (runId, seq) with a different body is still not applied (first write wins)", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "w", { start: NOW, agentId: "irileth", deviceId: "server-pc" });
    await postEvent(env, ev("w", 7, "log", { line: "FIRST" }));
    expect((await postEvent(env, ev("w", 7, "log", { line: "SECOND" }))).body.applied).toBe(false);
    const t = (await getLog(env, "w")).text;
    expect(t).toContain("FIRST"); expect(t).not.toContain("SECOND");
  });
  it("a different runId may reuse a seq; the ledger survives a restart on the same dataDir", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "p", { start: NOW, agentId: "irileth", deviceId: "server-pc" });
    await seedRun(env, "q", { start: NOW, agentId: "irileth", deviceId: "server-pc" });
    expect((await postEvent(env, ev("p", 50, "log", { line: "x" }))).body.applied).toBe(true);
    expect((await postEvent(env, ev("q", 50, "log", { line: "x" }))).body.applied).toBe(true);
    await env.core.close();
    const env2 = await startSchedEnv({ dataDir: env.dataDir, seed: false });
    expect((await postEvent(env2, ev("p", 50, "log", { line: "x" }))).body.applied).toBe(false);
  });
  it("replaying the whole stream of a run leaves it unchanged", async () => {
    const env = await startSchedEnv();
    const stream = [ev("rp", 1, "started", start), ev("rp", 2, "log", { line: "a" }), ev("rp", 3, "status", { status: "failed" }), ev("rp", 4, "ended", { status: "failed" }, "2026-12-16T16:00:00Z")];
    for (const e of stream) await postEvent(env, e);
    const before = JSON.stringify((await getRun(env, "rp")).body);
    for (const e of stream) expect((await postEvent(env, e)).body.applied).toBe(false);
    expect(JSON.stringify((await getRun(env, "rp")).body)).toBe(before);
  });
});

describe("out-of-order seq", () => {
  it("a higher-seq status wins even when it arrives first; the older one is recorded but does not move the status back", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "oo", { start: NOW, agentId: "irileth", deviceId: "server-pc" });
    await postEvent(env, ev("oo", 30, "status", { status: "failed" }));
    const late = await postEvent(env, ev("oo", 20, "status", { status: "running" }));
    expect(late.status).toBeLessThan(300);
    expect((await getRun(env, "oo")).body.status).toBe("failed");
    await postEvent(env, ev("oo", 31, "status", { status: "succeeded" }));
    await postEvent(env, ev("oo", 30, "status", { status: "failed" })); // replay
    expect((await getRun(env, "oo")).body.status).toBe("succeeded");
  });
  it("ended (seq 2) arriving before started (seq 1) leaves the run ended with both times", async () => {
    const env = await startSchedEnv();
    await postEvent(env, ev("ee", 1, "queued", { ...start, status: "queued" }, "2026-12-16T09:00:00Z"));
    await postEvent(env, ev("ee", 3, "ended", { status: "succeeded" }, "2026-12-16T10:00:00Z"));
    await postEvent(env, ev("ee", 2, "started", { status: "running" }, "2026-12-16T09:30:00Z"));
    expect((await getRun(env, "ee")).body).toMatchObject({ status: "succeeded", startedAt: "2026-12-16T09:30:00Z", endedAt: "2026-12-16T10:00:00Z", durationMs: 1_800_000 });
  });
  it("log lines are served in seq order whatever the arrival order", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "lo", { start: NOW, agentId: "irileth", deviceId: "server-pc" });
    for (const [seq, line] of [[13, "C"], [11, "A"], [12, "B"]] as const) await postEvent(env, ev("lo", seq, "log", { line }));
    expect((await getLog(env, "lo")).text.split("\n").filter(Boolean)).toEqual(["A", "B", "C"]);
  });
});

describe("hook runs: started for an unknown run from a paired PC's own token", () => {
  it("no agentId in the payload: core uses the claude-code RunAgent whose defaultDeviceId is the posting device, deviceId = that device, trigger manual, sessionRef = runId (A)", async () => {
    const env = await startSchedEnv({ seed: false });
    const u = await addUser(env, "member-1");
    const pc = await pairDevice(env, u, { kind: "pc", name: "[pc-1]" });
    await env.core.schedules.seed({ runAgents: [{ id: "claude-pc-1", name: "Claude Code [pc-1]", kind: "claude-code", defaultDeviceId: pc.deviceId, colour: "#B08968", scope: "shared", source: { type: "hook", ref: "[pc-1]" }, enabled: true }], schedules: [] });
    const r = await postEvent(env, ev("sess-1", 1, "started", { status: "running", hookEvent: "SessionStart", project: "[proj-1]" }), pc.token);
    expect(r.status).toBeLessThan(300);
    expect((await getRun(env, "sess-1")).body).toMatchObject({ agentId: "claude-pc-1", deviceId: pc.deviceId, trigger: "manual", status: "running", sessionRef: "sess-1" });
    await postEvent(env, ev("sess-1", 2, "ended", { status: "succeeded", hookEvent: "Stop", summary: "Fixed the bug." }), pc.token);
    expect((await getRun(env, "sess-1")).body).toMatchObject({ status: "succeeded", summary: "Fixed the bug." });
  });
  it("no matching RunAgent for the posting device: 404 or 422, no run", async () => {
    const env = await startSchedEnv({ seed: false });
    const u = await addUser(env, "member-1");
    const pc = await pairDevice(env, u, { kind: "pc", name: "[pc-1]" });
    expect([404, 422]).toContain((await postEvent(env, ev("sess-2", 1, "started", { status: "running" }), pc.token)).status);
    expect((await getRun(env, "sess-2")).status).toBe(404);
  });
});

describe("feed: topic runs", () => {
  it("run.updated {run} on every applied event, subject {kind: run, id}, topic runs, within 1 s", async () => {
    const env = await startSchedEnv();
    const s = await openStream(env.url, env.adminToken, "runs");
    await postEvent(env, ev("f1", 1, "started", start));
    const f = await s.next((x) => x.event === "run.updated");
    expect(f.data).toMatchObject({ topic: "runs", type: "run.updated", subject: { kind: "run", id: "f1" } });
    expect(RunSchema.parse(f.data.payload.run)).toMatchObject({ id: "f1", status: "running" });
    await postEvent(env, ev("f1", 2, "ended", { status: "failed" }));
    const g = await s.next((x) => x.event === "run.updated");
    expect(g.data.payload.run.status).toBe("failed");
    expect(BigInt(g.id!)).toBeGreaterThan(BigInt(f.id!));
  });
  it("heartbeat and log events update the run (run.updated) too, and a rejected (400) event publishes nothing", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "f2", { start: NOW, agentId: "irileth", deviceId: "server-pc" });
    const s = await openStream(env.url, env.adminToken, "runs");
    await postEvent(env, ev("f2", 5, "log", { line: "x" }));
    await s.next((x) => x.event === "run.updated");
    await postEvent(env, { ...ev("f2", 6, "status", { status: "exploded" }) });
    expect((await drain(s, 300)).filter((x) => x.event === "run.updated")).toHaveLength(0);
  });
  it("Last-Event-ID back-fills run events missed while disconnected", async () => {
    const env = await startSchedEnv();
    const s = await openStream(env.url, env.adminToken, "runs");
    await postEvent(env, ev("f3", 1, "started", start));
    const first = await s.next((x) => x.event === "run.updated");
    s.close();
    await postEvent(env, ev("f3", 2, "ended", { status: "succeeded" }));
    const s2 = await openStream(env.url, env.adminToken, "runs", first.id);
    const f = await s2.next((x) => x.event === "run.updated");
    expect(f.data.payload.run.status).toBe("succeeded");
  });
});

describe("conflict.updated on the feed", () => {
  it("a run that creates an overlap publishes conflict.updated {conflict} with subject {kind: conflict, id}; none for a harmless run", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "c1", { start: "2026-12-15T08:00:00Z", end: "2026-12-15T09:00:00Z", agentId: "irileth", deviceId: "server-pc" });
    const s = await openStream(env.url, env.adminToken, "runs");
    await seedRun(env, "c0", { start: "2026-12-15T08:10:00Z", end: "2026-12-15T08:20:00Z", agentId: "backup", deviceId: "server-pc" }); // netting-job is not heavy
    expect((await drain(s, 300)).filter((x) => x.event === "conflict.updated")).toHaveLength(0);
    await seedRun(env, "c2", { start: "2026-12-15T08:30:00Z", end: "2026-12-15T09:30:00Z", agentId: "claude-pc-1", deviceId: "server-pc" });
    const c = await s.next((x) => x.event === "conflict.updated");
    expect(c.data).toMatchObject({ topic: "runs", type: "conflict.updated", subject: { kind: "conflict" } });
    const conflict = ConflictSchema.parse(c.data.payload.conflict);
    expect(conflict).toMatchObject({ rule: "device-concurrency", severity: "warning" });
    expect(conflict.runIds.sort()).toEqual(["c1", "c2"]);
    expect(c.data.subject.id).toBe(conflict.id);
  });
  it("replaying the event that made the conflict publishes nothing more", async () => {
    const env = await startSchedEnv();
    await seedRun(env, "d1", { start: "2026-12-15T08:00:00Z", end: "2026-12-15T09:00:00Z", agentId: "irileth", deviceId: "server-pc" });
    await seedRun(env, "d2", { start: "2026-12-15T08:30:00Z", agentId: "claude-pc-1", deviceId: "server-pc" });
    const s = await openStream(env.url, env.adminToken, "runs");
    await postEvent(env, ev("d2", 1, "started", { status: "running", agentId: "claude-pc-1", deviceId: "server-pc" }, "2026-12-15T08:30:00Z"));
    await sleep(100);
    expect((await drain(s, 300)).filter((x) => x.event === "conflict.updated")).toHaveLength(0);
  });
});
