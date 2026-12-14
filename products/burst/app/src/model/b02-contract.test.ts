// SPDX-License-Identifier: AGPL-3.0-only
// B02 acceptance tests (Lydia): zod contract + fixture week.
// Assumed: ./index exports DeviceSchema, AgentSchema, ScheduleSchema, RunSchema,
// RunEventSchema, OutputRefSchema, ConflictSchema, EventSchema (zod). ../../fake/fixture
// exports `fixture` = { devices, agents, schedules, runs, runEvents, conflicts, events }
// (plain arrays; see fake/CONTRACT-B02.md).
import { describe, it, expect } from "vitest";
import {
  DeviceSchema,
  AgentSchema,
  ScheduleSchema,
  RunSchema,
  RunEventSchema,
  OutputRefSchema,
  ConflictSchema,
  EventSchema,
} from "./index";
import { fixture } from "../../fake/fixture";

const STATUSES = ["planned", "queued", "running", "succeeded", "failed", "cancelled", "skipped", "missed", "parked"];
const KINDS = ["iron", "claude-code", "netting-job", "frag"];

type Obj = Record<string, any>;
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const without = (o: Obj, k: string) => {
  const c = clone(o);
  delete c[k];
  return c;
};
const startOf = (r: Obj): number | undefined => {
  const s = r.startedAt ?? r.plannedStart;
  return s ? Date.parse(s) : undefined;
};
const endOf = (r: Obj): number | undefined => {
  if (r.endedAt) return Date.parse(r.endedAt);
  const s = startOf(r);
  const sch = (fixture.schedules as Obj[]).find((x) => x.id === r.scheduleId);
  const d = sch?.expectedDurationMin;
  return s !== undefined && d ? s + d * 60000 : undefined;
};

describe("fixture parses with the schemas", () => {
  it.each([
    ["devices", DeviceSchema],
    ["agents", AgentSchema],
    ["schedules", ScheduleSchema],
    ["runs", RunSchema],
    ["runEvents", RunEventSchema],
    ["conflicts", ConflictSchema],
    ["events", EventSchema],
  ] as const)("every fixture.%s item parses", (key, schema) => {
    const items = (fixture as Obj)[key] as Obj[];
    expect(Array.isArray(items)).toBe(true);
    expect(items.length).toBeGreaterThan(0);
    for (const it of items) {
      const r = schema.safeParse(it);
      expect(r.success, `${key} ${it.id ?? it.runId}: ${r.success ? "" : r.error.message}`).toBe(true);
    }
  });

  it("every run output parses as OutputRef", () => {
    const outs = (fixture.runs as Obj[]).flatMap((r) => r.outputs);
    expect(outs.length).toBeGreaterThan(0);
    for (const o of outs) expect(OutputRefSchema.safeParse(o).success).toBe(true);
  });

  it("ids are unique and references resolve", () => {
    const ids = (a: Obj[]) => a.map((x) => x.id);
    for (const k of ["devices", "agents", "schedules", "runs", "conflicts"]) {
      const l = ids((fixture as Obj)[k]);
      expect(new Set(l).size).toBe(l.length);
    }
    const dev = new Set(ids(fixture.devices as Obj[]));
    const ag = new Set(ids(fixture.agents as Obj[]));
    const sch = new Set(ids(fixture.schedules as Obj[]));
    const run = new Set(ids(fixture.runs as Obj[]));
    for (const s of fixture.schedules as Obj[]) {
      expect(ag.has(s.agentId)).toBe(true);
      expect(dev.has(s.deviceId)).toBe(true);
    }
    for (const r of fixture.runs as Obj[]) {
      expect(ag.has(r.agentId)).toBe(true);
      expect(dev.has(r.deviceId)).toBe(true);
      if (r.scheduleId) expect(sch.has(r.scheduleId)).toBe(true);
    }
    for (const c of fixture.conflicts as Obj[]) for (const id of c.runIds) expect(run.has(id)).toBe(true);
    for (const e of fixture.runEvents as Obj[]) expect(run.has(e.runId)).toBe(true);
  });
});

describe("invalid objects are rejected", () => {
  const dev = () => clone((fixture.devices as Obj[])[0]);
  const agent = () => clone((fixture.agents as Obj[])[0]);
  const sched = () => clone((fixture.schedules as Obj[]).find((s) => s.type === "recurring")!);
  const run = () => clone((fixture.runs as Obj[])[0]);
  const ev = () => clone((fixture.runEvents as Obj[])[0]);
  const out = () => clone((fixture.runs as Obj[]).flatMap((r) => r.outputs)[0]);
  const conf = () => clone((fixture.conflicts as Obj[])[0]);

  it("bad enums", () => {
    expect(DeviceSchema.safeParse({ ...dev(), kind: "toaster" }).success).toBe(false);
    expect(AgentSchema.safeParse({ ...agent(), kind: "robot" }).success).toBe(false);
    expect(AgentSchema.safeParse({ ...agent(), scope: "everywhere" }).success).toBe(false);
    expect(ScheduleSchema.safeParse({ ...sched(), type: "hourly" }).success).toBe(false);
    expect(ScheduleSchema.safeParse({ ...sched(), source: { type: "cron-tab", ref: "x" } }).success).toBe(false);
    expect(RunSchema.safeParse({ ...run(), status: "exploded" }).success).toBe(false);
    expect(RunSchema.safeParse({ ...run(), trigger: "psychic" }).success).toBe(false);
    expect(RunEventSchema.safeParse({ ...ev(), type: "boom" }).success).toBe(false);
    expect(ConflictSchema.safeParse({ ...conf(), severity: "catastrophe" }).success).toBe(false);
  });

  it("missing required fields", () => {
    for (const k of ["id", "name", "kind", "online"]) expect(DeviceSchema.safeParse(without(dev(), k)).success, `Device.${k}`).toBe(false);
    for (const k of ["id", "name", "kind", "colour", "scope", "enabled"]) expect(AgentSchema.safeParse(without(agent(), k)).success, `Agent.${k}`).toBe(false);
    for (const k of ["id", "agentId", "type", "tz", "deviceId", "paused"]) expect(ScheduleSchema.safeParse(without(sched(), k)).success, `Schedule.${k}`).toBe(false);
    for (const k of ["id", "agentId", "deviceId", "status", "trigger", "logRef", "outputs", "scope"]) expect(RunSchema.safeParse(without(run(), k)).success, `Run.${k}`).toBe(false);
    for (const k of ["runId", "seq", "ts", "type"]) expect(RunEventSchema.safeParse(without(ev(), k)).success, `RunEvent.${k}`).toBe(false);
    for (const k of ["joltPath", "scope", "kind", "bytes", "sha256"]) expect(OutputRefSchema.safeParse(without(out(), k)).success, `OutputRef.${k}`).toBe(false);
    for (const k of ["id", "kind", "runIds", "window", "rule", "severity"]) expect(ConflictSchema.safeParse(without(conf(), k)).success, `Conflict.${k}`).toBe(false);
  });

  it("wrong types", () => {
    expect(RunEventSchema.safeParse({ ...ev(), seq: "one" }).success).toBe(false);
    expect(OutputRefSchema.safeParse({ ...out(), bytes: "many" }).success).toBe(false);
    expect(DeviceSchema.safeParse({ ...dev(), online: "yes" }).success).toBe(false);
    expect(ConflictSchema.safeParse({ ...conf(), runIds: "r1" }).success).toBe(false);
  });

  it("times must be ISO-8601 UTC strings", () => {
    expect(RunSchema.safeParse({ ...run(), plannedStart: "tomorrow" }).success).toBe(false);
    expect(RunSchema.safeParse({ ...run(), plannedStart: "2026-12-14T04:44:00-06:00" }).success).toBe(false);
    expect(RunSchema.safeParse({ ...run(), plannedStart: "2026-12-14T10:44:00Z" }).success).toBe(true);
    expect(RunEventSchema.safeParse({ ...ev(), ts: "12/14/2026" }).success).toBe(false);
  });

  it("a recurring schedule's tz is an IANA zone string", () => {
    expect(ScheduleSchema.safeParse({ ...sched(), tz: 123 }).success).toBe(false);
  });
});

describe("fixture coverage", () => {
  it("covers all 4 agent kinds, incl. the named Iron agents, backup and frag", () => {
    const agents = fixture.agents as Obj[];
    expect(new Set(agents.map((a) => a.kind))).toEqual(new Set(KINDS));
    const names = agents.map((a) => a.name);
    for (const n of ["Irileth", "Lydia", "Hrongar", "Farengar"]) expect(names).toContain(n);
    expect(agents.some((a) => a.kind === "netting-job" && /backup/i.test(a.name))).toBe(true);
  });

  it("has three devices of kinds pc/server/cloud", () => {
    const kinds = new Set((fixture.devices as Obj[]).map((d) => d.kind));
    for (const k of ["pc", "server", "cloud"]) expect(kinds.has(k)).toBe(true);
  });

  it("covers every run status", () => {
    const seen = new Set((fixture.runs as Obj[]).map((r) => r.status));
    for (const s of STATUSES) expect(seen.has(s), `status ${s}`).toBe(true);
  });

  it("has recurring (cron, America/Chicago), once and manual schedules", () => {
    const ss = fixture.schedules as Obj[];
    expect(ss.some((s) => s.type === "recurring" && s.cron && s.tz === "America/Chicago")).toBe(true);
    expect(ss.some((s) => s.type === "once" && s.runAt)).toBe(true);
    expect(ss.some((s) => s.type === "manual")).toBe(true);
  });

  it("has runs in the week of Mon 2026-12-14", () => {
    const lo = Date.parse("2026-12-14T00:00:00Z");
    const hi = Date.parse("2026-12-21T00:00:00Z");
    const inWeek = (fixture.runs as Obj[]).filter((r) => {
      const s = startOf(r);
      return s !== undefined && s >= lo && s < hi;
    });
    expect(inWeek.length).toBeGreaterThanOrEqual(9);
  });

  it("has a DST week 2027-03-08..14: a Chicago recurring schedule with runs across the change", () => {
    const lo = Date.parse("2027-03-08T00:00:00Z");
    const hi = Date.parse("2027-03-15T06:00:00Z");
    const dstRuns = (fixture.runs as Obj[]).filter((r) => {
      const s = startOf(r);
      return s !== undefined && s >= lo && s < hi;
    });
    expect(dstRuns.length).toBeGreaterThanOrEqual(2);
    const bySchedule = new Map<string, Obj[]>();
    for (const r of dstRuns) if (r.scheduleId) bySchedule.set(r.scheduleId, [...(bySchedule.get(r.scheduleId) ?? []), r]);
    const across = [...bySchedule.entries()].filter(([id, rs]) => {
      const s = (fixture.schedules as Obj[]).find((x) => x.id === id)!;
      const before = rs.some((r) => startOf(r)! < Date.parse("2027-03-14T08:00:00Z"));
      const after = rs.some((r) => startOf(r)! >= Date.parse("2027-03-14T08:00:00Z"));
      return s.type === "recurring" && s.tz === "America/Chicago" && before && after;
    });
    expect(across.length).toBeGreaterThanOrEqual(1);
  });

  it("has overlap fixtures: conflicts for each rule plus a plain different-device overlap", () => {
    const conflicts = fixture.conflicts as Obj[];
    expect(new Set(conflicts.map((c) => c.rule)).size).toBeGreaterThanOrEqual(5);
    expect(new Set(conflicts.map((c) => c.severity))).toEqual(new Set(["info", "warning", "error"]));
    const conflicted = new Set(conflicts.flatMap((c) => c.runIds));
    const runs = (fixture.runs as Obj[]).filter((r) => startOf(r) !== undefined && endOf(r) !== undefined);
    let plain = 0;
    for (let i = 0; i < runs.length; i++)
      for (let j = i + 1; j < runs.length; j++) {
        const a = runs[i], b = runs[j];
        const overlap = startOf(a)! < endOf(b)! && startOf(b)! < endOf(a)!;
        if (overlap && a.deviceId !== b.deviceId && !(conflicted.has(a.id) && conflicted.has(b.id))) plain++;
      }
    expect(plain).toBeGreaterThanOrEqual(1);
  });
});
