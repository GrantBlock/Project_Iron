// SPDX-License-Identifier: AGPL-3.0-only
// B03 acceptance tests (Lydia): occurrence expansion, missed/parked merge, descriptions.
//
// Assumed signatures (./occurrences), all times ISO-8601 UTC strings:
//   expandOccurrences(schedules: Schedule[], { from: string, to: string }): Occurrence[]
//     window is [from, to), result sorted by plannedStart; plannedEnd = plannedStart + expectedDurationMin.
//     Occurrence = { scheduleId, agentId, deviceId, plannedStart, plannedEnd }
//     Cron and RRULE (no DTSTART; BYHOUR/BYMINUTE give the local time) expand in schedule.tz.
//   mergeRuns(occurrences: Occurrence[], runs: Run[], now: string, opts?: { graceMin?: number }): Item[]
//     sorted by plannedStart; Item is the Run itself when one matches (scheduleId + plannedStart),
//     else { ...occurrence, status: "missed" | "planned" } (missed when plannedStart + grace < now).
//   describeSchedule(schedule: Schedule): string
//   nextOccurrences(schedule: Schedule, now: string, count: number): Occurrence[]  (strictly after now)
import { describe, it, expect } from "vitest";
import { expandOccurrences, mergeRuns, describeSchedule, nextOccurrences } from "./occurrences";

type Obj = Record<string, any>;
const iso = (s: string) => new Date(s).toISOString();
const starts = (os: Obj[]) => os.map((o) => iso(o.plannedStart));

const base = {
  agentId: "lydia",
  deviceId: "server-pc",
  tz: "America/Chicago",
  expectedDurationMin: 30,
  source: { type: "iron-manifest", ref: "agents/schedule.yaml" },
  paused: false,
  scope: "shared",
};
const daily: Obj = { ...base, id: "s-daily", title: "Lydia morning check", type: "recurring", cron: "44 4 * * *" };
const weekly: Obj = {
  ...base,
  id: "s-weekly",
  title: "Weekly review",
  type: "recurring",
  rrule: "FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0;BYSECOND=0",
};
const once: Obj = { ...base, id: "s-once", title: "One shot", type: "once", runAt: "2026-12-16T15:00:00Z" };
const manual: Obj = { ...base, id: "s-manual", title: "By hand", type: "manual" };

const W = (from: string, to: string) => ({ from, to });

describe("expandOccurrences", () => {
  it("daily 4:44 America/Chicago is 10:44Z in winter and 09:44Z after 2027-03-14", () => {
    const occ = expandOccurrences([daily as any], W("2027-03-12T00:00:00Z", "2027-03-16T00:00:00Z"));
    expect(starts(occ)).toEqual([
      "2027-03-12T10:44:00.000Z",
      "2027-03-13T10:44:00.000Z",
      "2027-03-14T09:44:00.000Z",
      "2027-03-15T09:44:00.000Z",
    ]);
  });

  it("fills scheduleId, agentId, deviceId and plannedEnd = start + expectedDurationMin", () => {
    const [o] = expandOccurrences([daily as any], W("2026-12-14T00:00:00Z", "2026-12-15T00:00:00Z"));
    expect(o.scheduleId).toBe("s-daily");
    expect(o.agentId).toBe("lydia");
    expect(o.deviceId).toBe("server-pc");
    expect(iso(o.plannedStart)).toBe("2026-12-14T10:44:00.000Z");
    expect(iso(o.plannedEnd)).toBe("2026-12-14T11:14:00.000Z");
  });

  it("window is [from, to): from inclusive, to exclusive", () => {
    const inc = expandOccurrences([daily as any], W("2026-12-14T10:44:00Z", "2026-12-15T10:44:00Z"));
    expect(starts(inc)).toEqual(["2026-12-14T10:44:00.000Z"]);
    expect(expandOccurrences([daily as any], W("2026-12-14T10:44:01Z", "2026-12-15T10:43:59Z"))).toEqual([]);
  });

  it("weekly RRULE: Mondays 09:00 Chicago across a week of December", () => {
    const occ = expandOccurrences([weekly as any], W("2026-12-14T00:00:00Z", "2026-12-28T00:00:00Z"));
    expect(starts(occ)).toEqual(["2026-12-14T15:00:00.000Z", "2026-12-21T15:00:00.000Z"]);
  });

  it("weekly RRULE keeps local time across DST (15:00Z before, 14:00Z after 2027-03-14)", () => {
    const occ = expandOccurrences([weekly as any], W("2027-03-08T00:00:00Z", "2027-03-16T00:00:00Z"));
    expect(starts(occ)).toEqual(["2027-03-08T15:00:00.000Z", "2027-03-15T14:00:00.000Z"]);
  });

  it("once: included when runAt is in the window, excluded when out", () => {
    const inW = expandOccurrences([once as any], W("2026-12-14T00:00:00Z", "2026-12-21T00:00:00Z"));
    expect(starts(inW)).toEqual(["2026-12-16T15:00:00.000Z"]);
    expect(iso(inW[0].plannedEnd)).toBe("2026-12-16T15:30:00.000Z");
    expect(expandOccurrences([once as any], W("2026-12-17T00:00:00Z", "2026-12-24T00:00:00Z"))).toEqual([]);
    expect(expandOccurrences([once as any], W("2026-12-01T00:00:00Z", "2026-12-16T15:00:00Z"))).toEqual([]);
  });

  it("manual schedules produce no occurrences", () => {
    expect(expandOccurrences([manual as any], W("2026-12-14T00:00:00Z", "2027-12-14T00:00:00Z"))).toEqual([]);
  });

  it("merges several schedules, sorted by plannedStart", () => {
    const occ = expandOccurrences([weekly as any, once as any, daily as any, manual as any], W("2026-12-14T00:00:00Z", "2026-12-17T00:00:00Z"));
    const s = starts(occ);
    expect(s).toEqual([...s].sort());
    expect(occ.filter((o) => o.scheduleId === "s-daily")).toHaveLength(3);
    expect(occ.filter((o) => o.scheduleId === "s-weekly")).toHaveLength(1);
    expect(occ.filter((o) => o.scheduleId === "s-once")).toHaveLength(1);
    expect(occ.some((o) => o.scheduleId === "s-manual")).toBe(false);
  });

  it("is pure and deterministic", () => {
    const w = W("2026-12-14T00:00:00Z", "2026-12-21T00:00:00Z");
    expect(expandOccurrences([daily as any], w)).toEqual(expandOccurrences([daily as any], w));
  });
});

describe("mergeRuns", () => {
  const T0 = "2026-12-15T10:44:00Z"; // planned start of the occurrence under test
  const occ = () => expandOccurrences([daily as any], W("2026-12-15T00:00:00Z", "2026-12-16T00:00:00Z"));
  const at = (ms: number) => new Date(Date.parse(T0) + ms).toISOString();
  const MIN = 60000;
  const status = (now: string, runs: Obj[] = []) => {
    const out = mergeRuns(occ(), runs as any, now);
    expect(out).toHaveLength(1);
    return out[0] as Obj;
  };

  it("planned while now is before start", () => {
    expect(status(at(-MIN)).status).toBe("planned");
  });
  it("planned at start + 15 min - 1 ms", () => {
    expect(status(at(15 * MIN - 1)).status).toBe("planned");
  });
  it("planned at exactly start + 15 min (start + grace < now is strict)", () => {
    expect(status(at(15 * MIN)).status).toBe("planned");
  });
  it("missed at start + 15 min + 1 ms", () => {
    const m = status(at(15 * MIN + 1));
    expect(m.status).toBe("missed");
    expect(m.scheduleId).toBe("s-daily");
    expect(iso(m.plannedStart)).toBe(iso(T0));
  });
  it("graceMin option overrides the default", () => {
    const o = mergeRuns(occ(), [], at(5 * MIN + 1), { graceMin: 5 });
    expect((o[0] as Obj).status).toBe("missed");
    const p = mergeRuns(occ(), [], at(5 * MIN), { graceMin: 5 });
    expect((p[0] as Obj).status).toBe("planned");
  });

  it("an occurrence with a run (scheduleId + plannedStart) becomes that run, never missed", () => {
    const run = {
      id: "run-1", scheduleId: "s-daily", agentId: "lydia", deviceId: "server-pc", status: "succeeded",
      trigger: "schedule", plannedStart: T0, startedAt: at(2 * MIN), endedAt: at(20 * MIN), logRef: "log-1", outputs: [], scope: "shared",
    };
    const m = status(at(6 * 3600 * 1000), [run]);
    expect(m.id).toBe("run-1");
    expect(m.status).toBe("succeeded");
  });

  it("a running run stays running even past the grace", () => {
    const run = { id: "run-2", scheduleId: "s-daily", agentId: "lydia", deviceId: "server-pc", status: "running", trigger: "schedule", plannedStart: T0, startedAt: at(MIN), logRef: "l", outputs: [], scope: "shared" };
    expect(status(at(60 * MIN), [run]).status).toBe("running");
  });

  it("parked is kept from the run's status, not turned into missed", () => {
    const run = { id: "run-3", scheduleId: "s-daily", agentId: "lydia", deviceId: "server-pc", status: "parked", trigger: "schedule", plannedStart: T0, logRef: "l", outputs: [], scope: "shared" };
    const m = status(at(24 * 3600 * 1000), [run]);
    expect(m.status).toBe("parked");
    expect(m.id).toBe("run-3");
  });

  it("a run for another schedule or another plannedStart does not satisfy the occurrence", () => {
    const other = { id: "run-4", scheduleId: "s-other", agentId: "lydia", deviceId: "server-pc", status: "succeeded", trigger: "schedule", plannedStart: T0, logRef: "l", outputs: [], scope: "shared" };
    const wrongTime = { ...other, id: "run-5", scheduleId: "s-daily", plannedStart: "2026-12-14T10:44:00Z" };
    const m = mergeRuns(occ(), [other, wrongTime] as any, at(60 * MIN)).filter((x: Obj) => x.scheduleId === "s-daily" && iso(x.plannedStart) === iso(T0));
    expect(m).toHaveLength(1);
    expect((m[0] as Obj).status).toBe("missed");
  });

  it("does not mutate its inputs", () => {
    const o = occ();
    const copy = JSON.parse(JSON.stringify(o));
    mergeRuns(o, [], at(60 * MIN));
    expect(o).toEqual(copy);
  });
});

describe("describeSchedule", () => {
  it("daily 4:44 AM Central", () => {
    expect(describeSchedule(daily as any)).toBe("Daily 4:44 AM Central");
  });
  it("weekly and once and manual read as words", () => {
    expect(describeSchedule(weekly as any)).toMatch(/Weekly|Mon/);
    expect(describeSchedule(weekly as any)).toMatch(/9:00 AM/);
    expect(describeSchedule(weekly as any)).toMatch(/Central/);
    expect(describeSchedule(once as any)).toMatch(/Once/i);
    expect(describeSchedule(manual as any)).toMatch(/Manual/i);
  });
});

describe("nextOccurrences", () => {
  it("next 5 of the daily schedule after now", () => {
    const next = nextOccurrences(daily as any, "2026-12-14T12:00:00Z", 5);
    expect(starts(next)).toEqual([
      "2026-12-15T10:44:00.000Z",
      "2026-12-16T10:44:00.000Z",
      "2026-12-17T10:44:00.000Z",
      "2026-12-18T10:44:00.000Z",
      "2026-12-19T10:44:00.000Z",
    ]);
  });
  it("is strictly after now, and crosses the DST change", () => {
    const next = nextOccurrences(daily as any, "2027-03-13T10:44:00Z", 3);
    expect(starts(next)).toEqual(["2027-03-14T09:44:00.000Z", "2027-03-15T09:44:00.000Z", "2027-03-16T09:44:00.000Z"]);
  });
  it("once: one item in the future, none in the past; manual: none", () => {
    expect(starts(nextOccurrences(once as any, "2026-12-14T00:00:00Z", 5))).toEqual(["2026-12-16T15:00:00.000Z"]);
    expect(nextOccurrences(once as any, "2026-12-17T00:00:00Z", 5)).toEqual([]);
    expect(nextOccurrences(manual as any, "2026-12-14T00:00:00Z", 5)).toEqual([]);
  });
});
