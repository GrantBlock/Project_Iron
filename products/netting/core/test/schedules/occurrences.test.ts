// SPDX-License-Identifier: AGPL-3.0-only
// NT12: occurrences expanded server-side (cron + RRULE + IANA tz, DST). Oracle: Burst's B03 module, read only (A).
import { afterEach, describe, expect, it } from "vitest";
import { expandOccurrences } from "../../../../burst/app/src/model/occurrences";
import { closeAll, items, schedules, startSchedEnv } from "./helpers";

afterEach(closeAll);
const occ = async (env: any, q: string) => {
  const r = await env.call("GET", `/occurrences?${q}`, { token: env.adminToken });
  expect(r.status, r.text).toBe(200);
  return items(r.body) as Array<{ scheduleId: string; agentId: string; deviceId: string; plannedStart: string; plannedEnd: string }>;
};
const starts = (l: any[], id: string) => l.filter((o) => o.scheduleId === id).map((o) => o.plannedStart.replace(".000Z", "Z"));

describe("expansion", () => {
  it("cron in the schedule's own tz: 4:44 AM Central is 10:44Z in winter, one occurrence per day; plannedEnd = start + expectedDurationMin", async () => {
    const env = await startSchedEnv();
    const l = await occ(env, "from=2026-12-14T00:00:00Z&to=2026-12-17T00:00:00Z");
    expect(starts(l, "s-irileth")).toEqual(["2026-12-14T10:44:00Z", "2026-12-15T10:44:00Z", "2026-12-16T10:44:00Z"]);
    const o = l.find((x) => x.scheduleId === "s-irileth")!;
    expect(Date.parse(o.plannedEnd) - Date.parse(o.plannedStart)).toBe(60 * 60_000);
    expect(o).toMatchObject({ agentId: "irileth", deviceId: "server-pc" });
  });
  it("day-of-week cron (1-5) skips the weekend", async () => {
    const env = await startSchedEnv();
    const l = await occ(env, "from=2026-12-18T00:00:00Z&to=2026-12-22T00:00:00Z"); // Fri..Mon
    expect(starts(l, "s-lydia")).toEqual(["2026-12-18T10:00:00Z", "2026-12-21T10:00:00Z"]);
  });
  it("RRULE with BYHOUR/BYMINUTE (daily) and BYDAY (weekly Mon, Thu 9:00 Central)", async () => {
    const env = await startSchedEnv();
    const l = await occ(env, "from=2026-12-14T00:00:00Z&to=2026-12-21T00:00:00Z");
    expect(starts(l, "s-backup")).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"].map((d) => `${d}T06:30:00Z`));
    expect(starts(l, "s-weekly")).toEqual(["2026-12-14T15:00:00Z", "2026-12-17T15:00:00Z"]);
  });
  it("a once schedule appears once, inside its window only; manual and paused schedules never expand", async () => {
    const env = await startSchedEnv();
    expect(starts(await occ(env, "from=2026-12-17T00:00:00Z&to=2026-12-18T00:00:00Z"), "s-once")).toEqual(["2026-12-17T14:00:00Z"]);
    expect(starts(await occ(env, "from=2026-12-18T00:00:00Z&to=2026-12-25T00:00:00Z"), "s-once")).toEqual([]);
    const l = await occ(env, "from=2026-12-14T00:00:00Z&to=2026-12-21T00:00:00Z");
    expect(starts(l, "s-manual")).toEqual([]);
    expect(starts(l, "s-paused")).toEqual([]);
  });
  it("from is inclusive, to is exclusive", async () => {
    const env = await startSchedEnv();
    expect(starts(await occ(env, "from=2026-12-15T10:44:00Z&to=2026-12-16T10:44:00Z"), "s-irileth")).toEqual(["2026-12-15T10:44:00Z"]);
  });
  it("agent and device filters; bad or missing from/to is 400", async () => {
    const env = await startSchedEnv();
    const w = "from=2026-12-14T00:00:00Z&to=2026-12-21T00:00:00Z";
    expect(new Set((await occ(env, `${w}&agent=lydia`)).map((o) => o.agentId))).toEqual(new Set(["lydia"]));
    expect(new Set((await occ(env, `${w}&device=cloud-1`)).map((o) => o.deviceId))).toEqual(new Set(["cloud-1"]));
    expect(await occ(env, `${w}&agent=lydia&device=server-pc`)).toEqual([]);
    for (const q of ["from=soon&to=2026-12-21T00:00:00Z", "from=2026-12-14T00:00:00Z", ""]) expect((await env.call("GET", `/occurrences?${q}`, { token: env.adminToken })).status, q).toBe(400);
  });
  it("is sorted by plannedStart (then scheduleId)", async () => {
    const env = await startSchedEnv();
    const l = await occ(env, "from=2026-12-14T00:00:00Z&to=2026-12-21T00:00:00Z");
    expect(l.map((o) => o.plannedStart)).toEqual([...l.map((o) => o.plannedStart)].sort());
  });
});

describe("DST (America/Chicago spring forward 2027-03-14 at 2:00 AM)", () => {
  it("a 4:00 AM local schedule keeps local time: 10:00Z on 03-13, 09:00Z on 03-14 and after", async () => {
    const env = await startSchedEnv();
    const l = await occ(env, "from=2027-03-12T00:00:00Z&to=2027-03-16T00:00:00Z");
    expect(starts(l, "s-dst")).toEqual(["2027-03-12T10:00:00Z", "2027-03-13T10:00:00Z", "2027-03-14T09:00:00Z", "2027-03-15T09:00:00Z"]);
  });
  it("fall back 2027-11-07: 4:00 AM is 09:00Z before and 10:00Z after", async () => {
    const env = await startSchedEnv();
    const l = await occ(env, "from=2027-11-06T00:00:00Z&to=2027-11-09T00:00:00Z");
    expect(starts(l, "s-dst")).toEqual(["2027-11-06T09:00:00Z", "2027-11-07T10:00:00Z", "2027-11-08T10:00:00Z"]);
  });
  it("the RRULE midnight-thirty backup moves at the change: 00:30 on 03-14 is still CST (06:30Z), CDT (05:30Z) from 03-15", async () => {
    const env = await startSchedEnv();
    const l = await occ(env, "from=2027-03-13T00:00:00Z&to=2027-03-16T00:00:00Z");
    expect(starts(l, "s-backup")).toEqual(["2027-03-13T06:30:00Z", "2027-03-14T06:30:00Z", "2027-03-15T05:30:00Z"]);
  });
  it("an RRULE 03:30 local schedule is after the change on 03-14: 08:30Z (CDT), vs 09:30Z on 03-13 (CST)", () => {
    const s = { ...schedules.find((x) => x.id === "s-backup")!, id: "s-after", rrule: "FREQ=DAILY;BYHOUR=3;BYMINUTE=30;BYSECOND=0" };
    const l = expandOccurrences([s] as any, { from: "2027-03-13T00:00:00Z", to: "2027-03-16T00:00:00Z" });
    expect(l.map((o) => o.plannedStart.replace(".000Z", "Z"))).toEqual(["2027-03-13T09:30:00Z", "2027-03-14T08:30:00Z", "2027-03-15T08:30:00Z"]);
  });
});

describe("parity with Burst's expansion (same code, same answer, SPEC 2.8: Burst and Hoard must agree)", () => {
  it.each([
    ["Dec week", "2026-12-14T00:00:00Z", "2026-12-21T00:00:00Z"],
    ["DST week", "2027-03-08T00:00:00Z", "2027-03-15T06:00:00Z"],
    ["a month", "2027-01-01T00:00:00Z", "2027-02-01T00:00:00Z"],
  ])("%s", async (_n, from, to) => {
    const env = await startSchedEnv();
    const got = await occ(env, `from=${from}&to=${to}`);
    const norm = (l: any[]) => l.map((o) => `${o.scheduleId}|${o.plannedStart.replace(".000Z", "Z")}|${o.plannedEnd.replace(".000Z", "Z")}`).sort();
    expect(norm(got)).toEqual(norm(expandOccurrences(schedules.filter((s) => !s.paused && s.type !== "manual") as any, { from, to })));
  });
});
