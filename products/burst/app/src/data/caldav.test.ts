// SPDX-License-Identifier: AGPL-3.0-only
// Unit tests (Hrongar, B10): CalDAV multistatus + iCalendar parsing and week expansion.
import { describe, expect, it, vi } from "vitest";
import { calendarDataOf, expandEvents, fetchCalendar, parseICalendar, type CalEvent } from "./caldav";
import { DAV_EVENTS, multistatus } from "../../fake/dav";
import { weekDates } from "./time";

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
