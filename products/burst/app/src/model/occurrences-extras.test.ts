// SPDX-License-Identifier: AGPL-3.0-only
// Coder unit tests (Hrongar, B03): DST edges, cron day fields, words, and the fake's /api/occurrences.
import { describe, it, expect, afterAll } from "vitest";
import { expandOccurrences, describeSchedule, nextOccurrences } from "./occurrences";
import type { Schedule } from "./schemas";
import { startFake } from "../../fake/server";

const s = (x: Partial<Schedule>): Schedule => ({
  id: "x", agentId: "a", deviceId: "d", title: "t", type: "recurring", tz: "America/Chicago", expectedDurationMin: 10,
  source: { type: "iron-manifest", ref: "r" }, paused: false, scope: "shared", ...x,
});
const starts = (o: { plannedStart: string }[]) => o.map((x) => x.plannedStart);

describe("occurrences edges", () => {
  it("fall-back repeat hour (2027-11-07 01:30 Chicago) runs once, at the first 01:30 (CDT, 06:30Z)", () => {
    expect(starts(expandOccurrences([s({ cron: "30 1 * * *" })], { from: "2027-11-07T00:00:00Z", to: "2027-11-08T00:00:00Z" }))).toEqual(["2027-11-07T06:30:00.000Z"]);
  });
  it("spring-forward gap (2027-03-14 02:30 Chicago) moves to 03:30 CDT (08:30Z)", () => {
    expect(starts(expandOccurrences([s({ cron: "30 2 * * *" })], { from: "2027-03-14T00:00:00Z", to: "2027-03-15T00:00:00Z" }))).toEqual(["2027-03-14T08:30:00.000Z"]);
  });
  it("cron lists, ranges and steps; weekday field (Mon-Fri)", () => {
    const o = expandOccurrences([s({ cron: "0,30 9 * * 1-5" })], { from: "2026-12-18T00:00:00Z", to: "2026-12-22T00:00:00Z" });
    expect(starts(o)).toEqual(["2026-12-18T15:00:00.000Z", "2026-12-18T15:30:00.000Z", "2026-12-21T15:00:00.000Z", "2026-12-21T15:30:00.000Z"]);
    expect(expandOccurrences([s({ cron: "*/20 10 * * *" })], { from: "2026-12-14T00:00:00Z", to: "2026-12-15T00:00:00Z" })).toHaveLength(3);
  });
  it("other zones keep local time (Europe/London 07:00 across 2027-03-28)", () => {
    const o = expandOccurrences([s({ tz: "Europe/London", rrule: "FREQ=DAILY;BYHOUR=7;BYMINUTE=0" })], { from: "2027-03-27T00:00:00Z", to: "2027-03-29T00:00:00Z" });
    expect(starts(o)).toEqual(["2027-03-27T07:00:00.000Z", "2027-03-28T06:00:00.000Z"]);
  });
  it("words: weekdays, PM, once", () => {
    expect(describeSchedule(s({ cron: "15 21 * * 1,4" }))).toBe("Weekly Mon, Thu 9:15 PM Central");
    expect(describeSchedule(s({ type: "once", runAt: "2026-12-16T15:00:00Z" }))).toBe("Once Wed, Dec 16, 2026, 9:00 AM Central");
  });
  it("next occurrences of a yearly-ish cron look far enough ahead", () => {
    expect(starts(nextOccurrences(s({ cron: "0 12 1 1 *" }), "2026-12-14T00:00:00Z", 2))).toEqual(["2027-01-01T18:00:00.000Z", "2028-01-01T18:00:00.000Z"]);
  });
});

describe("fake GET /api/occurrences", () => {
  const fake = startFake();
  afterAll(async () => (await fake).close());
  const get = async (p: string) => fetch((await fake).url + p, { headers: { authorization: "Bearer test-token" } });
  it("serves expandOccurrences of the fixture, filtered by agent and device; 400 without a window", async () => {
    const all = await (await get("/api/occurrences?from=2026-12-14T00:00:00Z&to=2026-12-15T00:00:00Z")).json();
    expect(all.some((o: { scheduleId: string; plannedStart: string }) => o.scheduleId === "s-lydia-test" && o.plannedStart === "2026-12-14T10:44:00.000Z")).toBe(true);
    const lydia = await (await get("/api/occurrences?from=2026-12-14T00:00:00Z&to=2026-12-15T00:00:00Z&agent=lydia&device=cloud")).json();
    expect(lydia.map((o: { scheduleId: string }) => o.scheduleId)).toEqual(["s-lydia-test"]);
    expect((await get("/api/occurrences")).status).toBe(400);
  });
});
