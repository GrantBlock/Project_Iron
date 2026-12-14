// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { fixture } from "../../fake/fixture";
import { detectConflicts } from "./conflicts";

// B09 acceptance (Lydia, written before the code). Contract: CONTRACT-B09.md.
// Rule ids are the B02 fixture's: device-concurrency, account-budget, branch-write, busy-or-business-hours, missed-or-overrun.

const RULES = ["device-concurrency", "account-budget", "branch-write", "busy-or-business-hours", "missed-or-overrun"] as const;
const WEEK_FROM = Date.parse("2026-12-14T06:00:00Z"); // Mon 00:00 Central
const WEEK_TO = Date.parse("2026-12-21T06:00:00Z");
const NOW = "2026-12-16T15:30:00Z";

const startOf = (r: any) => Date.parse(r.startedAt ?? r.plannedStart);
const weekRuns = fixture.runs.filter((r) => startOf(r) >= WEEK_FROM && startOf(r) < WEEK_TO);
const ctx = (extra: Record<string, unknown> = {}) => ({
  devices: fixture.devices, agents: fixture.agents, schedules: fixture.schedules, personalEvents: fixture.events, now: NOW, ...extra,
});
const sameSet = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

describe("fixture week 2026-12-14..20", () => {
  const found = detectConflicts(weekRuns as any, ctx() as any);

  it("returns schema-shaped conflicts with the five known rule ids only", () => {
    expect(found.length).toBeGreaterThan(0);
    for (const c of found) {
      expect(RULES).toContain(c.rule);
      expect(["info", "warning", "error"]).toContain(c.severity);
      expect(c.runIds.length).toBeGreaterThan(0);
      expect(Date.parse(c.window.start)).toBeLessThanOrEqual(Date.parse(c.window.end));
    }
  });

  it("is pure: same input, same output, input not mutated", () => {
    const before = JSON.stringify(weekRuns);
    expect(detectConflicts(weekRuns as any, ctx() as any)).toEqual(found);
    expect(JSON.stringify(weekRuns)).toBe(before);
  });

  for (const fx of fixture.conflicts) {
    it(`flags the fixture's ${fx.rule} conflict (${fx.severity}) on the same runs`, () => {
      const hit = found.find((c) => c.rule === fx.rule && fx.runIds.every((id) => c.runIds.includes(id)));
      expect(hit, `${fx.rule} on ${fx.runIds.join(",")}`).toBeDefined();
      expect(hit!.severity).toBe(fx.severity);
    });
  }

  it("device-concurrency window is the overlap of the two heavy runs", () => {
    const fx = fixture.conflicts.find((c) => c.rule === "device-concurrency")!;
    const hit = found.find((c) => c.rule === "device-concurrency" && fx.runIds.every((id) => c.runIds.includes(id)))!;
    expect(hit.window).toEqual(fx.window);
  });

  it("has severities info, warning and error", () => {
    expect(new Set(found.map((c) => c.severity))).toEqual(new Set(["info", "warning", "error"]));
  });

  it("does not flag the plain overlap of two runs on different devices", () => {
    const ms = (r: any) => [startOf(r), r.endedAt ? Date.parse(r.endedAt) : startOf(r) + 60 * 60000];
    let pair: [any, any] | undefined;
    for (const a of weekRuns) for (const b of weekRuns) {
      if (a.id >= b.id || a.deviceId === b.deviceId || !a.endedAt || !b.endedAt) continue;
      if (Math.min(ms(a)[1], ms(b)[1]) - Math.max(ms(a)[0], ms(b)[0]) > 60000) pair ??= [a, b];
    }
    expect(pair, "fixture has a different-device overlap").toBeDefined();
    const [a, b] = pair!;
    expect(found.filter((c) => c.runIds.includes(a.id) && c.runIds.includes(b.id))).toEqual([]);
    // and the fixture itself does not list it
    expect(fixture.conflicts.filter((c) => c.runIds.includes(a.id) && c.runIds.includes(b.id))).toEqual([]);
  });

  it("does not flag a queued run waiting on a busy device", () => {
    const queued = weekRuns.find((r) => r.status === "queued")!;
    expect(found.filter((c) => c.rule === "device-concurrency" && c.runIds.includes(queued.id))).toEqual([]);
  });
});

// ------------------------------------------------------------ inline boundaries
// Dec 2026 is CST (UTC-6). Quiet hours: 02:00-05:00 Central = 08:00-11:00Z. Heavy = agent kind iron or claude-code.
const dev = (id: string) => ({ id, name: id, kind: "server", os: "Linux", online: true });
const ag = (id: string, kind = "iron") => ({ id, name: id, kind, colour: "#888888", scope: "shared", source: { type: "x", ref: "x" }, enabled: true });
const sch = (id: string, agentId: string, deviceId: string, min: number) => ({ id, agentId, title: id, type: "recurring", cron: "0 2 * * *", tz: "America/Chicago", expectedDurationMin: min, deviceId, paused: false, scope: "shared" });
const mk = (id: string, startZ: string, min: number, over: Record<string, unknown> = {}) => ({
  id, scheduleId: `s-${over.agentId ?? "a1"}`, agentId: "a1", deviceId: "d1", status: "succeeded", trigger: "schedule",
  plannedStart: startZ, startedAt: startZ, endedAt: new Date(Date.parse(startZ) + min * 60000).toISOString(),
  durationMs: min * 60000, logRef: `logs/${id}.log`, outputs: [], scope: "shared", ...over,
});
const base = {
  devices: [dev("d1"), dev("d2")],
  agents: [ag("a1"), ag("a2"), ag("a3", "netting-job")],
  schedules: [sch("s-a1", "a1", "d1", 30), sch("s-a2", "a2", "d1", 30), sch("s-a3", "a3", "d1", 30)],
  now: "2026-12-16T12:00:00Z",
};
const run = (rs: any[], extra: Record<string, unknown> = {}) => detectConflicts(rs as any, { ...base, ...extra } as any);
const only = (cs: any[], rule: string) => cs.filter((c) => c.rule === rule);

describe("device-concurrency (1 heavy run per device)", () => {
  it("two heavy runs overlapping 1 minute on one device: warning", () => {
    const cs = only(run([mk("x", "2026-12-16T08:00:00Z", 30), mk("y", "2026-12-16T08:29:00Z", 30, { agentId: "a2", scheduleId: "s-a2" })]), "device-concurrency");
    expect(cs).toHaveLength(1);
    expect(cs[0].severity).toBe("warning");
    expect(sameSet(cs[0].runIds, ["x", "y"])).toBe(true);
  });
  it("back to back (end == start) is not an overlap", () => {
    expect(only(run([mk("x", "2026-12-16T08:00:00Z", 30), mk("y", "2026-12-16T08:30:00Z", 30, { agentId: "a2", scheduleId: "s-a2" })]), "device-concurrency")).toEqual([]);
  });
  it("same time on different devices is not flagged", () => {
    expect(run([mk("x", "2026-12-16T08:00:00Z", 30), mk("y", "2026-12-16T08:00:00Z", 30, { agentId: "a2", scheduleId: "s-a2", deviceId: "d2" })])).toEqual([]);
  });
  it("a non-heavy job (netting-job) does not count", () => {
    expect(only(run([mk("x", "2026-12-16T08:00:00Z", 30), mk("y", "2026-12-16T08:00:00Z", 30, { agentId: "a3", scheduleId: "s-a3" })]), "device-concurrency")).toEqual([]);
  });
  it("planned and queued runs do not occupy the device", () => {
    const y = { agentId: "a2", scheduleId: "s-a2" };
    expect(only(run([mk("x", "2026-12-16T08:00:00Z", 30), mk("y", "2026-12-16T08:10:00Z", 30, { ...y, status: "queued", startedAt: undefined, endedAt: undefined })]), "device-concurrency")).toEqual([]);
  });
});

describe("account-budget (5 h window, over 75 % of a 180 min budget = over 135 min)", () => {
  const t = (min: number, id = "x", o: Record<string, unknown> = {}) => mk(id, "2026-12-16T08:00:00Z", min, { account: "team-a", ...o });
  it("136 min in one window: warning", () => {
    const cs = only(run([t(136)]), "account-budget");
    expect(cs).toHaveLength(1);
    expect(cs[0].severity).toBe("warning");
    expect(cs[0].runIds).toContain("x");
  });
  it("135 min exactly is not over", () => expect(only(run([t(135)]), "account-budget")).toEqual([]));
  it("two runs of one account in one window add up", () => {
    const cs = only(run([mk("x", "2026-12-16T08:00:00Z", 70, { account: "team-a" }), mk("y", "2026-12-16T10:00:00Z", 70, { account: "team-a", agentId: "a2", scheduleId: "s-a2" })]), "account-budget");
    expect(cs).toHaveLength(1);
    expect(sameSet(cs[0].runIds, ["x", "y"])).toBe(true);
  });
  it("runs more than 5 h apart do not add up", () => {
    expect(only(run([mk("x", "2026-12-16T03:00:00Z", 70, { account: "team-a" }), mk("y", "2026-12-16T09:00:00Z", 70, { account: "team-a", agentId: "a2", scheduleId: "s-a2", deviceId: "d2" })]), "account-budget")).toEqual([]);
  });
  it("different accounts do not add up", () => {
    expect(only(run([mk("x", "2026-12-16T08:00:00Z", 70, { account: "team-a" }), mk("y", "2026-12-16T09:10:00Z", 70, { account: "team-b", agentId: "a2", scheduleId: "s-a2", deviceId: "d2" })]), "account-budget")).toEqual([]);
  });
});

describe("branch-write (error)", () => {
  const w = (id: string, startZ: string, branch: string, dev2 = "d2") => mk(id, startZ, 30, { agentId: "a2", scheduleId: "s-a2", deviceId: dev2, links: { branch } });
  it("two overlapping runs on one branch: error", () => {
    const cs = only(run([mk("x", "2026-12-16T08:00:00Z", 30, { links: { branch: "collide/run" } }), w("y", "2026-12-16T08:10:00Z", "collide/run")]), "branch-write");
    expect(cs).toHaveLength(1);
    expect(cs[0].severity).toBe("error");
    expect(sameSet(cs[0].runIds, ["x", "y"])).toBe(true);
  });
  it("different branches are fine", () => {
    expect(only(run([mk("x", "2026-12-16T08:00:00Z", 30, { links: { branch: "a" } }), w("y", "2026-12-16T08:10:00Z", "b")]), "branch-write")).toEqual([]);
  });
  it("same branch, not overlapping in time, is fine", () => {
    expect(only(run([mk("x", "2026-12-16T08:00:00Z", 30, { links: { branch: "a" } }), w("y", "2026-12-16T08:30:00Z", "a")]), "branch-write")).toEqual([]);
  });
});

describe("busy-or-business-hours (info; 9:00 AM - 9:00 PM Central by run start)", () => {
  const at = (z: string) => only(run([mk("x", z, 5)], { now: "2026-12-17T12:00:00Z" }), "busy-or-business-hours");
  it("8:59 AM is outside", () => expect(at("2026-12-16T14:59:00Z")).toEqual([]));
  it("9:00 AM is inside: info", () => {
    const cs = at("2026-12-16T15:00:00Z");
    expect(cs).toHaveLength(1);
    expect(cs[0].severity).toBe("info");
    expect(cs[0].runIds).toEqual(["x"]);
  });
  it("8:59 PM is inside", () => expect(at("2026-12-17T02:59:00Z")).toHaveLength(1));
  it("9:00 PM is outside", () => expect(at("2026-12-17T03:00:00Z")).toEqual([]));
  it("2:44 AM is outside", () => expect(at("2026-12-16T08:44:00Z")).toEqual([]));
  it("follows Central DST: 9:00 AM CDT (14:00Z in July) is inside, 14:00Z in December is not", () => {
    expect(at("2026-07-15T14:00:00Z")).toHaveLength(1);
    expect(at("2026-12-16T14:00:00Z")).toEqual([]);
  });
  it("a run over a personal event marked busy at night: info", () => {
    const ev = { id: "e", calendarId: "personal", title: "[Busy]", start: "2026-12-16T08:10:00Z", end: "2026-12-16T09:00:00Z", allDay: false, busy: true };
    const cs = only(run([mk("x", "2026-12-16T08:00:00Z", 30)], { personalEvents: [ev] }), "busy-or-business-hours");
    expect(cs).toHaveLength(1);
    expect(cs[0].severity).toBe("info");
    expect(only(run([mk("x", "2026-12-16T08:00:00Z", 30)], { personalEvents: [{ ...ev, busy: false }] }), "busy-or-business-hours")).toEqual([]);
  });
});

describe("missed-or-overrun (error; 2x expected duration)", () => {
  const running = (nowZ: string) =>
    only(run([mk("x", "2026-12-16T08:00:00Z", 0, { status: "running", endedAt: undefined, durationMs: undefined })], { now: nowZ }), "missed-or-overrun");
  it("a missed run: error", () => {
    const cs = only(run([mk("m", "2026-12-16T08:00:00Z", 0, { status: "missed", startedAt: undefined, endedAt: undefined, durationMs: undefined })]), "missed-or-overrun");
    expect(cs).toHaveLength(1);
    expect(cs[0].severity).toBe("error");
    expect(cs[0].runIds).toEqual(["m"]);
  });
  it("running at exactly 2x expected (60 min) is not yet over", () => expect(running("2026-12-16T09:00:00Z")).toEqual([]));
  it("running 1 minute past 2x expected: error", () => {
    const cs = running("2026-12-16T09:01:00Z");
    expect(cs).toHaveLength(1);
    expect(cs[0].severity).toBe("error");
  });
  it("a succeeded run that took long is not flagged", () => {
    expect(only(run([mk("x", "2026-12-16T08:00:00Z", 200)]), "missed-or-overrun")).toEqual([]);
  });
});
