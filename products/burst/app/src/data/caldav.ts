// SPDX-License-Identifier: AGPL-3.0-only
// Personal events, read only from CalDAV (B10, O4 = a). A small hand-written client in place of `tsdav` (A): one
// `REPORT` calendar-query per calendar with the device token (`Authorization: Bearer`), the multistatus read with a
// regex (only `calendar-data` is needed), and an iCalendar VEVENT parser covering what a personal calendar needs here:
// UTC, TZID and floating times, `VALUE=DATE` all-day events, DTEND or DURATION, weekly / daily RRULEs (INTERVAL, BYDAY,
// COUNT, UNTIL) and EXDATE. Instances for a week are expanded in the viewer's zone with B03's Intl helpers.
import { z } from "zod";
import { zonedToUtc } from "../model";
import { addDays, localOf, startOfDay, VIEW_TZ } from "./time";
import type { DataConfig } from "./client";

export interface CalendarRef {
  id: string;
  name: string;
  /** Path under the Netting origin, e.g. /dav/calendars/test/personal/ */
  href: string;
}

/** (A) No discovery (PROPFIND) yet: the one personal calendar of the fake fixture. */
export const DEFAULT_CALENDARS: CalendarRef[] = [{ id: "personal", name: "Personal", href: "/dav/calendars/test/personal/" }];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** One parsed VEVENT (SPEC `Event`, plus the recurrence parts the expansion needs). Times are ms since the epoch. */
export const EventSchema = z.object({
  id: z.string().min(1),
  calendarId: z.string().min(1),
  title: z.string(),
  allDay: z.boolean(),
  /** Timed: UTC instant. All-day: local start date "YYYY-MM-DD". */
  start: z.union([z.number().finite(), z.string().regex(DATE_RE)]),
  /** Duration in minutes (timed) or days (all-day, at least 1). */
  length: z.number().nonnegative(),
  /** Zone of the wall clock a recurrence repeats in. */
  tz: z.string().min(1),
  rrule: z
    .object({
      freq: z.enum(["DAILY", "WEEKLY"]),
      interval: z.number().int().positive(),
      byday: z.array(z.number().int().min(0).max(6)),
      count: z.number().int().positive().optional(),
      until: z.number().finite().optional(),
    })
    .optional(),
  exdates: z.array(z.string().regex(DATE_RE)),
  location: z.string().optional(),
});
export type CalEvent = z.infer<typeof EventSchema>;

/** One instance shown in a week: `id` is the UID, or `UID@YYYY-MM-DD` (viewer date) for a recurring event. */
export interface EventInstance {
  id: string;
  uid: string;
  calendarId: string;
  title: string;
  allDay: boolean;
  /** Viewer-local date. */
  date: string;
  /** Minutes since local midnight (0 for all-day). */
  minute: number;
  /** Minutes long, clipped at local midnight (0 for all-day). */
  minutes: number;
}

// ---------- XML ----------

const unescapeXml = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&amp;/g, "&");

/** The iCalendar texts of a CalDAV multistatus (each `calendar-data`). */
export function calendarDataOf(xml: string): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<(?:[\w-]+:)?calendar-data\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?calendar-data>/g)) {
    const raw = m[1].trim();
    const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(raw);
    out.push(cdata ? cdata[1] : unescapeXml(raw));
  }
  return out;
}

// ---------- iCalendar ----------

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

/** Index of the first ':' not inside a quoted parameter value (one linear scan), or -1. */
function firstColonOutsideQuotes(line: string): number {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (c === ":" && !quoted) return i;
  }
  return -1;
}

/** Content lines, unfolded (RFC 5545 3.1). */
function lines(text: string): Prop[] {
  const unfolded = text.replace(/\r\n|\r/g, "\n").replace(/\n[ \t]/g, "");
  const out: Prop[] = [];
  for (const line of unfolded.split("\n")) {
    if (!line.trim()) continue;
    const colon = firstColonOutsideQuotes(line);
    if (colon < 0) continue;
    const [name, ...ps] = line.slice(0, colon).split(";");
    const params: Record<string, string> = {};
    for (const p of ps) {
      const eq = p.indexOf("=");
      if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
    }
    out.push({ name: name.toUpperCase(), params, value: line.slice(colon + 1) });
  }
  return out;
}

/** RFC 5545 3.3.11 TEXT unescape in one pass (\\\\ \\n \\N \\, \\;), so an escaped backslash never starts another escape. */
const unescapeText = (s: string) => s.replace(/\\([nN,;\\])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const ymd = (v: string) => `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;

/** A DATE or DATE-TIME value: all-day date, or UTC ms (Z, TZID, or floating in fallbackTz). */
function parseWhen(p: Prop, fallbackTz: string): { date: string } | { ms: number; tz: string } {
  const v = p.value.trim();
  if (p.params.VALUE === "DATE" || /^\d{8}$/.test(v)) {
    if (!/^\d{8}$/.test(v)) throw new Error(`bad DATE ${v}`);
    return { date: ymd(v) };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v);
  if (!m) throw new Error(`bad DATE-TIME ${v}`);
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  // A UTC time repeats at a fixed UTC time (RFC 5545 3.3.5), not at the viewer's wall clock.
  if (m[7]) return { ms: Date.UTC(y, mo - 1, d, h, mi, s), tz: "UTC" };
  const tz = p.params.TZID ?? fallbackTz;
  return { ms: zonedToUtc(y, mo, d, h, mi, tz) + s * 1000, tz };
}

/** ISO 8601 duration (P1D, PT1H30M, P1W) in minutes. */
function durationMinutes(v: string): number {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) throw new Error(`bad DURATION ${v}`);
  const [w, d, h, mi, s] = m.slice(2).map((x) => Number(x ?? 0));
  return w * 7 * 1440 + d * 1440 + h * 60 + mi + s / 60;
}

function parseRrule(v: string, startWeekday: number, tz: string): CalEvent["rrule"] {
  const parts = Object.fromEntries(v.split(";").map((kv) => kv.split("=") as [string, string]).map(([k, x]) => [k.toUpperCase(), x ?? ""]));
  const freq = parts.FREQ;
  if (freq !== "WEEKLY" && freq !== "DAILY") return undefined; // unsupported: shown once (A)
  const byday = parts.BYDAY
    ? parts.BYDAY.split(",").map((d) => WEEKDAYS.indexOf(d.trim().toUpperCase())).filter((i) => i >= 0)
    : freq === "WEEKLY" ? [startWeekday] : [];
  let until: number | undefined;
  if (parts.UNTIL) {
    const w = parseWhen({ name: "UNTIL", params: {}, value: parts.UNTIL }, tz);
    until = "ms" in w ? w.ms : startOfDay(addDays(w.date, 1), tz) - 1;
  }
  return { freq, interval: Math.max(1, Number(parts.INTERVAL ?? 1) || 1), byday, count: parts.COUNT ? Number(parts.COUNT) : undefined, until };
}

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** The VEVENTs of one iCalendar object (calendar `calendarId`); invalid events are skipped. */
export function parseICalendar(text: string, calendarId: string, viewerTz = VIEW_TZ): CalEvent[] {
  const out: CalEvent[] = [];
  let cur: Prop[] | null = null;
  let depth = 0; // nested components (VALARM, ...) inside the current VEVENT
  for (const p of lines(text)) {
    const comp = p.value.trim().toUpperCase();
    if (p.name === "BEGIN" && comp === "VEVENT" && !cur) {
      cur = [];
      depth = 0;
      continue;
    }
    if (!cur) continue;
    if (p.name === "END" && comp === "VEVENT") {
      // Always closes the event, even when a nested component was left unclosed, so later events survive.
      const e = toEvent(cur, calendarId, viewerTz);
      if (e) out.push(e);
      cur = null;
      depth = 0;
    } else if (p.name === "BEGIN") depth++;
    else if (p.name === "END") depth = Math.max(0, depth - 1);
    else if (depth === 0) cur.push(p);
  }
  return out;
}

function toEvent(props: Prop[], calendarId: string, viewerTz: string): CalEvent | null {
  const get = (n: string) => props.find((p) => p.name === n);
  try {
    const uid = get("UID")?.value.trim();
    const dtstart = get("DTSTART");
    if (!uid || !dtstart) return null;
    if (get("RECURRENCE-ID")) return null; // (A) overridden instances are not merged yet
    const start = parseWhen(dtstart, viewerTz);
    const dtend = get("DTEND");
    const dur = get("DURATION");
    let length: number;
    let startValue: number | string;
    let tz: string;
    if ("date" in start) {
      startValue = start.date;
      tz = viewerTz;
      const end = dtend ? parseWhen(dtend, viewerTz) : null;
      length = end && "date" in end ? Math.round((Date.parse(end.date) - Date.parse(start.date)) / 86_400_000) : dur ? Math.round(durationMinutes(dur.value) / 1440) : 1;
      length = Math.max(1, length);
    } else {
      startValue = start.ms;
      tz = start.tz;
      const end = dtend ? parseWhen(dtend, tz) : null;
      length = end && "ms" in end ? (end.ms - start.ms) / 60_000 : dur ? durationMinutes(dur.value) : 0;
      length = Math.max(0, length);
    }
    const startDate = typeof startValue === "string" ? startValue : localOf(startValue, tz).date;
    const rr = get("RRULE");
    const exdates: string[] = [];
    for (const ex of props.filter((p) => p.name === "EXDATE")) {
      for (const v of ex.value.split(",")) {
        const w = parseWhen({ ...ex, value: v }, tz);
        exdates.push("date" in w ? w.date : localOf(w.ms, tz).date);
      }
    }
    const status = get("STATUS")?.value.trim().toUpperCase();
    if (status === "CANCELLED") return null;
    const parsed = EventSchema.safeParse({
      id: uid,
      calendarId,
      title: unescapeText(get("SUMMARY")?.value ?? ""),
      allDay: typeof startValue === "string",
      start: startValue,
      length,
      tz,
      rrule: rr ? parseRrule(rr.value, weekdayOf(startDate), tz) : undefined,
      exdates,
      location: get("LOCATION") ? unescapeText(get("LOCATION")!.value) : undefined,
    });
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// ---------- Expansion ----------

const MAX_STEPS = 20_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Start dates (in the event's zone) of every occurrence up to and including `last`, honouring COUNT and UNTIL. */
function occurrenceDates(e: CalEvent, first: string, last: string): string[] {
  const startDate = typeof e.start === "string" ? e.start : localOf(e.start, e.tz).date;
  if (!e.rrule) return startDate <= last ? [startDate] : [];
  const r = e.rrule;
  const out: string[] = [];
  let n = 0;
  const startMonday = addDays(startDate, -((weekdayOf(startDate) + 6) % 7));
  // Jump ahead by whole intervals to just before the window, counting the skipped occurrences for COUNT.
  let from = startDate;
  const periodDays = r.freq === "DAILY" ? r.interval : 7 * r.interval;
  const anchor = r.freq === "DAILY" ? startDate : startMonday;
  const skip = Math.floor(daysBetween(anchor, first) / periodDays) - 1;
  const countable = r.count === undefined || r.freq === "WEEKLY" || !r.byday.length;
  if (skip > 0 && countable) {
    from = addDays(anchor, skip * periodDays);
    if (r.count !== undefined) {
      if (r.freq === "DAILY") n = skip;
      else {
        const firstWeek = r.byday.filter((b) => addDays(startMonday, (b + 6) % 7) >= startDate).length + (r.byday.includes(weekdayOf(startDate)) ? 0 : 1);
        n = firstWeek + (skip - 1) * r.byday.length;
      }
      if (n >= r.count) return [];
    }
  }
  for (let i = 0, d = from; i < MAX_STEPS && d <= last; i++, d = addDays(d, 1)) {
    const days = Math.round((Date.parse(d) - Date.parse(startDate)) / 86_400_000);
    let hit: boolean;
    if (r.freq === "DAILY") hit = days % r.interval === 0 && (!r.byday.length || r.byday.includes(weekdayOf(d)));
    else {
      const weeks = Math.floor(Math.round((Date.parse(d) - Date.parse(startMonday)) / 86_400_000) / 7);
      hit = weeks % r.interval === 0 && r.byday.includes(weekdayOf(d));
    }
    if (d === startDate) hit = true; // DTSTART is always the first instance
    if (!hit) continue;
    if (r.until !== undefined && instantOf(e, d) > r.until) break;
    n++;
    if (r.count !== undefined && n > r.count) break;
    if (d >= first && !e.exdates.includes(d)) out.push(d);
  }
  return out;
}

/** UTC start of the occurrence on date (wall clock of DTSTART in e.tz). */
function instantOf(e: CalEvent, date: string): number {
  if (typeof e.start === "string") return startOfDay(date, e.tz);
  const l = localOf(e.start, e.tz);
  const [y, m, d] = date.split("-").map(Number);
  return zonedToUtc(y, m, d, Math.floor(l.minute / 60), l.minute % 60, e.tz) + (e.start % 60_000);
}

/** Every instance of the events that touches the viewer dates (one per day it covers, clipped at local midnight). */
export function expandEvents(events: CalEvent[], dates: string[], viewerTz = VIEW_TZ): EventInstance[] {
  if (!dates.length) return [];
  const first = dates[0];
  const last = dates[dates.length - 1];
  const want = new Set(dates);
  const out: EventInstance[] = [];
  for (const e of events) {
    // Look back far enough for multi-day events that start before the window.
    const backDays = e.allDay ? e.length : Math.ceil(e.length / 1440) + 1;
    for (const d of occurrenceDates(e, addDays(first, -backDays), last)) {
      const id = e.rrule ? `${e.id}@${e.allDay ? d : localOf(instantOf(e, d), viewerTz).date}` : e.id;
      const base = { id, uid: e.id, calendarId: e.calendarId, title: e.title };
      if (e.allDay) {
        // Only the days of this occurrence inside the window (a very long all-day event costs at most a week).
        for (let k = Math.max(0, daysBetween(d, first)), end = Math.min(e.length, daysBetween(d, last) + 1); k < end; k++) {
          const day = addDays(d, k);
          if (want.has(day)) out.push({ ...base, allDay: true, date: day, minute: 0, minutes: 0 });
        }
        continue;
      }
      const s = instantOf(e, d);
      const end = s + e.length * 60_000;
      const ls = localOf(s, viewerTz);
      if (want.has(ls.date)) out.push({ ...base, allDay: false, date: ls.date, minute: ls.minute, minutes: Math.min(e.length, 1440 - ls.minute) });
      // (A) continuation days of an event past midnight, from 00:00
      for (let day = addDays(ls.date, 1); startOfDay(day, viewerTz) < end && day <= last; day = addDays(day, 1)) {
        if (!want.has(day)) continue;
        const from = startOfDay(day, viewerTz);
        out.push({ ...base, id: `${id}#${day}`, allDay: false, date: day, minute: 0, minutes: Math.min(1440, (end - from) / 60_000) });
      }
    }
  }
  return out;
}

// ---------- Client ----------

const QUERY = `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><d:getetag/><c:calendar-data/></d:prop>
  <c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"/></c:comp-filter></c:filter>
</c:calendar-query>`;

/** All events of a calendar (one REPORT, no time range: recurrences are expanded locally per week). */
export async function fetchCalendar(config: DataConfig, cal: CalendarRef, fetchFn: typeof fetch = (...a) => fetch(...a)): Promise<CalEvent[]> {
  const url = config.baseUrl.replace(/\/+$/, "") + cal.href;
  const res = await fetchFn(url, {
    method: "REPORT",
    headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/xml; charset=utf-8", Depth: "1" },
    body: QUERY,
  });
  if (res.status !== 207 && !res.ok) throw new Error(`CalDAV ${cal.id}: ${res.status}`);
  return calendarDataOf(await res.text()).flatMap((t) => parseICalendar(t, cal.id));
}
