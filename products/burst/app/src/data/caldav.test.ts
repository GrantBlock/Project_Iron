// SPDX-License-Identifier: AGPL-3.0-only
// Unit tests (Hrongar, B10): CalDAV multistatus + iCalendar parsing and week expansion.
import { describe, expect, it, vi } from "vitest";
import { calendarDataOf, expandEvents, fetchCalendar, parseICalendar, type CalEvent } from "./caldav";
import { DAV_EVENTS, multistatus } from "../../fake/dav";
import { weekDates } from "./time";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CalendarToggles } from "../events/CalendarToggles";
import { createEventsStore } from "../events/store";

const all = (): CalEvent[] => calendarDataOf(multistatus("/dav/calendars/test/personal/")).flatMap((t) => parseICalendar(t, "personal"));

describe("caldav", () => {
  it("reads every calendar-data of the fake multistatus", () => {
    expect(calendarDataOf(multistatus("/dav/x/"))).toEqual(DAV_EVENTS.map((e) => e.ics));
    expect(calendarDataOf("<c:calendar-data><![CDATA[BEGIN:VCALENDAR]]></c:calendar-data>")).toEqual(["BEGIN:VCALENDAR"]);
  });

  it("parses timed, all-day and weekly events (VTIMEZONE skipped)", () => {
    const ev = all();
    expect(ev.map((e) => e.id)).toEqual(["b10-dentist", "b10-party", "b10-piano"]);
    expect(ev[0]).toMatchObject({ title: "Dentist", allDay: false, start: Date.parse("2026-12-14T15:00:00Z"), length: 60 });
    expect(ev[1]).toMatchObject({ title: "Holiday party", allDay: true, start: "2026-12-16", length: 1 });
    expect(ev[2]).toMatchObject({ allDay: false, length: 60, tz: "America/Chicago", rrule: { freq: "WEEKLY", byday: [4], interval: 1 } });
  });

  it("expands the week of Dec 14 in Central time", () => {
    const got = expandEvents(all(), weekDates("2026-12-14")).map((i) => [i.id, i.date, i.minute, i.minutes]);
    expect(got).toEqual([
      ["b10-dentist", "2026-12-14", 540, 60],
      ["b10-party", "2026-12-16", 0, 0],
      ["b10-piano@2026-12-17", "2026-12-17", 1110, 60],
    ]);
    expect(expandEvents(all(), weekDates("2026-12-21")).map((i) => i.id)).toEqual(["b10-piano@2026-12-24"]);
    expect(expandEvents(all(), weekDates("2026-11-23")).map((i) => i.id)).toEqual([]);
  });

  it("keeps the wall clock across DST and honours COUNT, UNTIL, INTERVAL, EXDATE and folded lines", () => {
    const ics = (rule: string, extra = "") =>
      `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:x\r\nDTSTART;TZID=America/Chicago:20260302T090000\r\nDURATION:PT30M\r\n${rule}\r\n${extra}SUMMARY:Long\r\n  title\r\nEND:VEVENT\r\nEND:VCALENDAR`;
    const ev = parseICalendar(ics("RRULE:FREQ=WEEKLY;BYDAY=MO"), "c");
    expect(ev[0].title).toBe("Long title");
    const mar9 = expandEvents(ev, weekDates("2026-03-09"));
    expect(mar9.map((i) => [i.id, i.minute, i.minutes])).toEqual([["x@2026-03-09", 540, 30]]);
    expect(expandEvents(parseICalendar(ics("RRULE:FREQ=WEEKLY;COUNT=1"), "c"), weekDates("2026-03-09"))).toEqual([]);
    expect(expandEvents(parseICalendar(ics("RRULE:FREQ=WEEKLY;UNTIL=20260305T000000Z"), "c"), weekDates("2026-03-09"))).toEqual([]);
    expect(expandEvents(parseICalendar(ics("RRULE:FREQ=WEEKLY;INTERVAL=2"), "c"), weekDates("2026-03-09"))).toEqual([]);
    expect(expandEvents(parseICalendar(ics("RRULE:FREQ=WEEKLY;INTERVAL=2"), "c"), weekDates("2026-03-16"))).toHaveLength(1);
    expect(expandEvents(parseICalendar(ics("RRULE:FREQ=DAILY", "EXDATE;TZID=America/Chicago:20260310T090000\r\n"), "c"), weekDates("2026-03-09")).map((i) => i.date))
      .toEqual(["2026-03-09", "2026-03-11", "2026-03-12", "2026-03-13", "2026-03-14", "2026-03-15"]);
  });

  it("unescapes TEXT in one pass", () => {
    const ev = parseICalendar("BEGIN:VEVENT\r\nUID:t\r\nDTSTART:20261214T150000Z\r\nSUMMARY:C:\\\\new\\, x\r\nLOCATION:a\\;b\\Nc\\nd\r\nEND:VEVENT", "c");
    expect(ev[0].title).toBe("C:\\new, x");
    expect(ev[0].location).toBe("a;b\nc\nd");
  });

  it("repeats a UTC (Z) DTSTART at a fixed UTC time across DST", () => {
    const ev = parseICalendar("BEGIN:VEVENT\r\nUID:u\r\nDTSTART:20260302T150000Z\r\nDURATION:PT1H\r\nRRULE:FREQ=WEEKLY\r\nEND:VEVENT", "c");
    expect(ev[0].tz).toBe("UTC");
    expect(expandEvents(ev, weekDates("2026-03-02")).map((i) => i.minute)).toEqual([540]); // 9:00 CST
    expect(expandEvents(ev, weekDates("2026-03-09")).map((i) => [i.id, i.minute])).toEqual([["u@2026-03-09", 600]]); // 10:00 CDT
  });

  it("splits name and value at the first colon outside quotes, fast on long lines", () => {
    const ev = parseICalendar('BEGIN:VEVENT\r\nUID:q\r\nDTSTART:20261214T150000Z\r\nLOCATION;ALTREP="http://x:1/a":Room: 4\r\nEND:VEVENT', "c");
    expect(ev[0].location).toBe("Room: 4");
    const long = `X-LONG;P=${'"a:b";'.repeat(20000)}Q=1:v`;
    const t = Date.now();
    expect(parseICalendar(`BEGIN:VEVENT\r\nUID:l\r\nDTSTART:20261214T150000Z\r\n${long}\r\nEND:VEVENT`, "c")).toHaveLength(1);
    expect(Date.now() - t).toBeLessThan(500);
  });

  it("handles nested components and keeps later events after an unclosed VALARM", () => {
    const a = "BEGIN:VEVENT\r\nUID:a\r\nDTSTART:20261214T150000Z\r\nBEGIN:VALARM\r\nSUMMARY:alarm\r\nUID:wrong\r\nEND:VALARM\r\nSUMMARY:A\r\nEND:VEVENT";
    const b = "BEGIN:VEVENT\r\nUID:b\r\nDTSTART:20261214T150000Z\r\nBEGIN:VALARM\r\nTRIGGER:-PT5M\r\nEND:VEVENT";
    const c = "BEGIN:VEVENT\r\nUID:c\r\nDTSTART:20261214T150000Z\r\nSUMMARY:C\r\nEND:VEVENT";
    const ev = parseICalendar(`BEGIN:VCALENDAR\r\n${a}\r\n${b}\r\n${c}\r\nEND:VCALENDAR`, "c");
    expect(ev.map((e) => [e.id, e.title])).toEqual([["a", "A"], ["b", ""], ["c", "C"]]);
  });

  it("expands from the window start: old daily events, COUNT after a jump, and long all-day events", () => {
    const daily = (rule: string) => parseICalendar(`BEGIN:VEVENT\r\nUID:d\r\nDTSTART;TZID=America/Chicago:19500102T090000\r\nDURATION:PT30M\r\n${rule}\r\nEND:VEVENT`, "c");
    expect(expandEvents(daily("RRULE:FREQ=DAILY"), weekDates("2026-12-14"))).toHaveLength(7);
    expect(expandEvents(daily("RRULE:FREQ=DAILY;INTERVAL=3"), weekDates("2026-12-14")).map((i) => i.date)).toEqual(["2026-12-16", "2026-12-19"]); // 28105 days to Dec 14, so Dec 16 is a multiple of 3
    // 1950-01-02 is a Monday: weekly MO,WE with COUNT = 2 * weeks up to and including the week of 2026-12-14.
    const weeks = Math.round((Date.parse("2026-12-14") - Date.parse("1950-01-02")) / 86_400_000 / 7) + 1;
    const wk = (count: number) => parseICalendar(`BEGIN:VEVENT\r\nUID:w\r\nDTSTART;TZID=America/Chicago:19500102T090000\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=${count}\r\nEND:VEVENT`, "c");
    expect(expandEvents(wk(2 * weeks), weekDates("2026-12-14")).map((i) => i.date)).toEqual(["2026-12-14", "2026-12-16"]);
    expect(expandEvents(wk(2 * weeks - 1), weekDates("2026-12-14")).map((i) => i.date)).toEqual(["2026-12-14"]);
    expect(expandEvents(wk(2 * weeks - 2), weekDates("2026-12-14"))).toEqual([]);
    expect(expandEvents(daily("RRULE:FREQ=DAILY;COUNT=3"), weekDates("2026-12-14"))).toEqual([]);
    const long = parseICalendar("BEGIN:VEVENT\r\nUID:z\r\nDTSTART;VALUE=DATE:20000101\r\nDTEND;VALUE=DATE:99991231\r\nEND:VEVENT", "c");
    const t = Date.now();
    expect(expandEvents(long, weekDates("2026-12-14")).map((i) => i.date)).toEqual(weekDates("2026-12-14"));
    expect(Date.now() - t).toBeLessThan(200);
  });

  it("shows a small Calendar unavailable line only when loading failed", async () => {
    const store = createEventsStore();
    expect(renderToStaticMarkup(createElement(CalendarToggles, { store }))).not.toContain("Calendar unavailable");
    await store.load({ baseUrl: "http://x", token: "t" }, (async () => new Response("", { status: 500 })) as unknown as typeof fetch);
    expect(store.get().status).toBe("error");
    expect(renderToStaticMarkup(createElement(CalendarToggles, { store }))).toContain("Calendar unavailable");
  });

  it("skips invalid and cancelled events", () => {
    expect(parseICalendar("BEGIN:VEVENT\r\nSUMMARY:no uid\r\nEND:VEVENT", "c")).toEqual([]);
    expect(parseICalendar("BEGIN:VEVENT\r\nUID:a\r\nDTSTART:garbage\r\nEND:VEVENT", "c")).toEqual([]);
    expect(parseICalendar("BEGIN:VEVENT\r\nUID:a\r\nDTSTART:20261214T150000Z\r\nSTATUS:CANCELLED\r\nEND:VEVENT", "c")).toEqual([]);
  });

  it("sends one REPORT with the Bearer token to the calendar href", async () => {
    const f = vi.fn(async () => new Response(multistatus("/dav/c/"), { status: 207 }));
    const ev = await fetchCalendar({ baseUrl: "http://127.0.0.1:1/", token: "tk" }, { id: "personal", name: "Personal", href: "/dav/c/" }, f as unknown as typeof fetch);
    expect(ev).toHaveLength(3);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:1/dav/c/");
    expect(init.method).toBe("REPORT");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tk");
    await expect(fetchCalendar({ baseUrl: "http://x", token: "t" }, { id: "p", name: "P", href: "/dav/" }, (async () => new Response("", { status: 401 })) as unknown as typeof fetch)).rejects.toThrow(/401/);
  });
});
