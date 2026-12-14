// SPDX-License-Identifier: AGPL-3.0-only
// Coder unit tests (Hrongar, B03): DST edges, cron day fields, words, and the fake's /api/occurrences.
import { describe, it, expect, afterAll } from "vitest";
import { expandOccurrences, describeSchedule, nextOccurrences, MAX_PER_SCHEDULE } from "./occurrences";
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

describe("review r1 fixes", () => {
  const jan = { from: "2027-01-01T00:00:00Z", to: "2027-02-01T00:00:00Z" };
  const year = { from: "2027-01-01T00:00:00Z", to: "2028-01-01T00:00:00Z" };
  it.each([
    "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;BYHOUR=9",
    "FREQ=DAILY;COUNT=3;BYHOUR=9",
    "FREQ=DAILY;UNTIL=20270110T000000Z;BYHOUR=9",
    "FREQ=MONTHLY;BYMONTHDAY=1,2;BYSETPOS=1",
    "FREQ=WEEKLY;BYDAY=1MO;BYHOUR=9",
    "FREQ=MONTHLY;BYMONTHDAY=1;BYDAY=-1FR",
  ])("throws unsupported RRULE part: %s", (rrule) => {
    expect(() => expandOccurrences([s({ rrule })], jan)).toThrow(/unsupported RRULE part/);
  });
  it("INTERVAL=1 and BYSECOND=0 are accepted; BYDAY is de-duplicated and sorted for words", () => {
    expect(expandOccurrences([s({ rrule: "FREQ=DAILY;INTERVAL=1;BYHOUR=9;BYSECOND=0" })], jan)).toHaveLength(31);
    expect(describeSchedule(s({ rrule: "FREQ=WEEKLY;BYDAY=TH,MO,TH;BYHOUR=9" }))).toBe("Weekly Mon, Thu 9:00 AM Central");
  });
  it.each(["1,,2 * * * *", "-5 * * * *", "60 * * * *", "0 24 * * *", "0 0 0 * *", "0 0 * 13 *", "0 0 * * 8", "5- * * * *", "*/0 * * * *", "a * * * *"])(
    "rejects malformed cron %s",
    (cron) => {
      expect(() => expandOccurrences([s({ cron })], jan)).toThrow(/bad cron field/);
    },
  );
  it("sorts cron values numerically (10 before 9 would be wrong)", () => {
    const o = expandOccurrences([s({ cron: "0 10,9 * * *" })], { from: "2027-01-04T00:00:00Z", to: "2027-01-05T00:00:00Z" });
    expect(starts(o)).toEqual(["2027-01-04T15:00:00.000Z", "2027-01-04T16:00:00.000Z"]);
  });
  it("day-of-month and day-of-week: both restricted is OR; a '*'-started field makes it AND (Vixie)", () => {
    // Jan 2027: the 1st and 15th are Fridays; Mondays are 4, 11, 18, 25.
    expect(expandOccurrences([s({ cron: "0 9 1,15 * 1" })], jan)).toHaveLength(6);
    expect(expandOccurrences([s({ cron: "0 9 */2 * 1" })], jan).length).toBe(2); // odd days that are Mondays: 11, 25
  });
  it(`caps at ${MAX_PER_SCHEDULE} per schedule per call, earliest first`, () => {
    const o = expandOccurrences([s({ cron: "* * * * *" })], year);
    expect(o).toHaveLength(MAX_PER_SCHEDULE);
    expect(o[0].plannedStart).toBe("2027-01-01T00:00:00.000Z");
  });
  it("dense year windows are fast (*/5 and hourly, America/Chicago, generous 300 ms bound)", () => {
    const t0 = performance.now();
    const five = expandOccurrences([s({ cron: "*/5 * * * *" })], year);
    const hourly = expandOccurrences([s({ cron: "0 * * * *" })], year);
    const ms = performance.now() - t0;
    expect(five).toHaveLength(MAX_PER_SCHEDULE);
    expect(hourly).toHaveLength(8760);
    expect(ms).toBeLessThan(300);
  });
  it("per-day offset cache keeps DST right across a year (4:44 AM Central)", () => {
    const o = expandOccurrences([s({ cron: "44 4 * * *" })], year);
    expect(o).toHaveLength(365);
    expect(o.find((x) => x.plannedStart.startsWith("2027-01-15"))?.plannedStart).toBe("2027-01-15T10:44:00.000Z");
    expect(o.find((x) => x.plannedStart.startsWith("2027-07-15"))?.plannedStart).toBe("2027-07-15T09:44:00.000Z");
  });
});
