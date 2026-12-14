// SPDX-License-Identifier: AGPL-3.0-only
// Burst occurrences (B03): expand schedules into planned occurrences, merge runs (missed/parked), describe schedules.
// Pure functions, no clock reads: callers pass `now`. Times in and out are ISO-8601 UTC strings.
// Expansion is in-house over Intl (no cron-parser/rrule): every candidate is a local wall time in the schedule's
// IANA tz, converted to UTC, so DST keeps the local time (4:44 AM Central is 10:44Z in winter, 09:44Z in summer).
// The zone offset is read once per local day (two Intl calls); only a day near a DST change resolves each time.
// Cap: at most MAX_PER_SCHEDULE (10,000) occurrences per schedule per call, earliest first; the rest are dropped.
// Cron: numbers only (no MON/JAN names); tokens are N, N-M, *, with an optional /step; malformed tokens throw.
// Day-of-month and day-of-week follow Vixie cron: both restricted -> either matches; if either starts with "*", both must.
// RRULE: no DTSTART in the schema, so INTERVAL other than 1, COUNT, UNTIL, BYSETPOS, ordinal BYDAY (1MO, -1FR) and any
// other part not listed in rruleRule throw "unsupported RRULE part" instead of giving wrong occurrences.
import type { Occurrence, Run, Schedule } from "./schemas.ts";

export interface Window {
  from: string;
  to: string;
}
export type MissedOrPlanned = Occurrence & { status: "missed" | "planned" };
export type Item = Run | MissedOrPlanned;

const MIN = 60_000;
const DAY = 86_400_000;
const DOW = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const DOW_WORD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MAX_PER_SCHEDULE = 10_000;

/** A schedule's rule, reduced to "which local days" and "which local times". */
interface Rule {
  times: Array<[number, number]>; // [hour, minute], sorted
  day(y: number, m: number, d: number, dow: number): boolean; // m is 1-12, dow 0 = Sunday
  kind: "daily" | "weekly" | "other";
  dows: number[]; // for weekly words
}

// ---------- time zone helpers (Intl) ----------

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsFmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

/** Local wall-clock fields of a UTC instant in tz. */
export function localParts(ms: number, tz: string): { y: number; m: number; d: number; h: number; mi: number; s: number } {
  const p: Record<string, number> = {};
  for (const x of partsFmt(tz).formatToParts(new Date(ms))) if (x.type !== "literal") p[x.type] = Number(x.value);
  return { y: p.year, m: p.month, d: p.day, h: p.hour % 24, mi: p.minute, s: p.second };
}

/** Offset of tz from UTC at an instant, in ms (local - UTC). */
function offsetAt(ms: number, tz: string): number {
  const l = localParts(ms, tz);
  return Date.UTC(l.y, l.m - 1, l.d, l.h, l.mi, l.s) - Math.floor(ms / 1000) * 1000;
}

/** UTC instant of a local wall time in tz. Fall-back repeats take the first; spring-forward gaps shift forward. */
export function zonedToUtc(y: number, m: number, d: number, h: number, mi: number, tz: string): number {
  const wall = Date.UTC(y, m - 1, d, h, mi);
  const before = wall - offsetAt(wall - DAY / 2, tz);
  const after = wall - offsetAt(wall + DAY / 2, tz);
  const ok = [before, after].filter((c) => c + offsetAt(c, tz) === wall);
  return ok.length ? Math.min(...ok) : before; // gap: the pre-change offset moves the time forward
}

// ---------- cron (5 fields: minute hour day-of-month month day-of-week) ----------

const CRON_TOKEN = /^(\*|\d+(-\d+)?)(\/\d+)?$/;

function cronField(text: string, lo: number, hi: number): number[] | null {
  if (text === "*" || text === "?") return null; // unrestricted
  const out = new Set<number>();
  for (const part of text.split(",")) {
    if (!CRON_TOKEN.test(part)) throw new Error(`bad cron field "${text}"`);
    const [range, stepText] = part.split("/");
    const step = stepText ? Number(stepText) : 1;
    let a: number;
    let b: number;
    if (range === "*") [a, b] = [lo, hi];
    else if (range.includes("-")) [a, b] = range.split("-").map(Number) as [number, number];
    else [a, b] = [Number(range), stepText ? hi : Number(range)];
    if (![a, b, step].every(Number.isInteger) || step < 1 || a < lo || b > hi || a > b) throw new Error(`bad cron field "${text}"`);
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return [...out].sort((x, y) => x - y);
}

function cronRule(expr: string): Rule {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) throw new Error(`cron needs 5 fields: "${expr}"`);
  const min = cronField(f[0], 0, 59) ?? range(0, 59);
  const hour = cronField(f[1], 0, 23) ?? range(0, 23);
  const dom = cronField(f[2], 1, 31);
  const mon = cronField(f[3], 1, 12);
  const dowRaw = cronField(f[4], 0, 7);
  const dow = dowRaw ? [...new Set(dowRaw.map((v) => v % 7))].sort((a, b) => a - b) : null;
  const star = f[2].startsWith("*") || f[4].startsWith("*"); // Vixie: a "*..." day field turns OR into AND
  const times = hour.flatMap((h) => min.map((m) => [h, m] as [number, number]));
  return {
    times,
    day: (_y, m, d, wd) => {
      if (mon && !mon.includes(m)) return false;
      if (dom && dow) return star ? dom.includes(d) && dow.includes(wd) : dom.includes(d) || dow.includes(wd);
      if (dom) return dom.includes(d);
      if (dow) return dow.includes(wd);
      return true;
    },
    kind: !dom && !mon && !dow ? "daily" : !dom && !mon && dow ? "weekly" : "other",
    dows: dow ?? [],
  };
}

// ---------- RRULE (no DTSTART: BYHOUR/BYMINUTE are local time in tz) ----------

function rruleRule(text: string): Rule {
  const p: Record<string, string> = {};
  for (const kv of text.replace(/^RRULE:/i, "").split(";")) {
    const [k, v] = kv.split("=");
    if (k && v !== undefined) p[k.trim().toUpperCase()] = v.trim().toUpperCase();
  }
  const unsupported = (part: string) => new Error(`unsupported RRULE part ${part} (no DTSTART): "${text}"`);
  for (const k of Object.keys(p)) {
    if (!["FREQ", "INTERVAL", "BYHOUR", "BYMINUTE", "BYSECOND", "BYMONTH", "BYMONTHDAY", "BYDAY", "WKST"].includes(k)) throw unsupported(k);
  }
  if (p.INTERVAL !== undefined && Number(p.INTERVAL) !== 1) throw unsupported(`INTERVAL=${p.INTERVAL}`);
  if (p.BYSECOND !== undefined && p.BYSECOND !== "0") throw unsupported(`BYSECOND=${p.BYSECOND}`);
  const nums = (k: string, lo: number, hi: number, dflt: number[]) => {
    if (!p[k]) return dflt;
    const v = p[k].split(",").map(Number);
    if (!v.every((n) => Number.isInteger(n) && n >= lo && n <= hi)) throw new Error(`bad RRULE ${k}`);
    return v.sort((a, b) => a - b);
  };
  const hours = nums("BYHOUR", 0, 23, [0]);
  const mins = nums("BYMINUTE", 0, 59, [0]);
  const byMonth = p.BYMONTH ? nums("BYMONTH", 1, 12, []) : null;
  const byMonthDay = p.BYMONTHDAY ? nums("BYMONTHDAY", 1, 31, []) : null;
  const byDay = p.BYDAY
    ? [
        ...new Set(
          p.BYDAY.split(",").map((c) => {
            if (/^[+-]?\d+[A-Z]{2}$/.test(c)) throw unsupported(`BYDAY=${c}`);
            const i = DOW.indexOf(c);
            if (i < 0) throw new Error(`bad RRULE BYDAY "${c}"`);
            return i;
          }),
        ),
      ].sort((a, b) => a - b)
    : null;
  const freq = p.FREQ;
  if (!["DAILY", "WEEKLY", "MONTHLY"].includes(freq)) throw new Error(`RRULE FREQ ${freq ?? "(none)"} not supported`);
  if (freq === "WEEKLY" && !byDay) throw new Error("weekly RRULE without DTSTART needs BYDAY");
  if (freq === "MONTHLY" && !byMonthDay) throw new Error("monthly RRULE without DTSTART needs BYMONTHDAY");
  return {
    times: hours.flatMap((h) => mins.map((m) => [h, m] as [number, number])),
    day: (_y, m, d, wd) =>
      (!byMonth || byMonth.includes(m)) && (!byMonthDay || byMonthDay.includes(d)) && (!byDay || byDay.includes(wd)),
    kind: freq === "DAILY" && !byDay && !byMonth ? "daily" : freq === "WEEKLY" && !byMonth ? "weekly" : "other",
    dows: byDay ?? [],
  };
}

function range(a: number, b: number): number[] {
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

function ruleOf(s: Schedule): Rule | null {
  if (s.type !== "recurring") return null;
  if (s.cron) return cronRule(s.cron);
  if (s.rrule) return rruleRule(s.rrule);
  return null;
}

// ---------- expansion ----------

function occ(s: Schedule, start: number): Occurrence {
  return {
    scheduleId: s.id,
    agentId: s.agentId,
    deviceId: s.deviceId,
    plannedStart: new Date(start).toISOString(),
    plannedEnd: new Date(start + (s.expectedDurationMin ?? 0) * MIN).toISOString(),
  };
}

function expandOne(s: Schedule, from: number, to: number): Occurrence[] {
  if (s.type === "once") {
    const t = s.runAt ? Date.parse(s.runAt) : NaN;
    return t >= from && t < to ? [occ(s, t)] : [];
  }
  const rule = ruleOf(s);
  if (!rule) return [];
  const out: Occurrence[] = [];
  // Walk local calendar days covering the window (one spare day each side for the offset).
  const first = localParts(from - DAY, s.tz);
  const last = localParts(to + DAY, s.tz);
  const lastDay = Date.UTC(last.y, last.m - 1, last.d);
  for (let day = Date.UTC(first.y, first.m - 1, first.d); day <= lastDay; day += DAY) {
    const dt = new Date(day);
    const [y, m, d] = [dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()];
    if (!rule.day(y, m, d, dt.getUTCDay())) continue;
    // One offset for the whole local day when it is the same a day either side (no DST change near); else resolve each time.
    const off = offsetAt(day - DAY, s.tz);
    const steady = off === offsetAt(day + 2 * DAY, s.tz);
    for (const [h, mi] of rule.times) {
      const t = steady ? day + (h * 60 + mi) * MIN - off : zonedToUtc(y, m, d, h, mi, s.tz);
      if (t >= from && t < to) out.push(occ(s, t));
      if (out.length >= MAX_PER_SCHEDULE) return out;
    }
  }
  return out;
}

const byStart = <T extends { plannedStart?: string; scheduleId?: string }>(a: T, b: T) =>
  Date.parse(a.plannedStart ?? "") - Date.parse(b.plannedStart ?? "") || (a.scheduleId ?? "").localeCompare(b.scheduleId ?? "");

/** Planned occurrences of the schedules in [from, to), sorted by plannedStart. `manual` gives none. */
export function expandOccurrences(schedules: Schedule[], window: Window): Occurrence[] {
  const from = Date.parse(window.from);
  const to = Date.parse(window.to);
  if (Number.isNaN(from) || Number.isNaN(to)) throw new Error("from/to must be dates");
  if (to <= from) return [];
  return schedules.flatMap((s) => expandOne(s, from, to)).sort(byStart);
}

/** The next `count` occurrences strictly after `now`. */
export function nextOccurrences(schedule: Schedule, now: string, count: number): Occurrence[] {
  const from = Date.parse(now) + 1;
  if (schedule.type === "manual" || count <= 0) return [];
  if (schedule.type === "once") return expandOne(schedule, from, Infinity).slice(0, count);
  let span = 8 * DAY;
  for (;;) {
    const got = expandOne(schedule, from, from + span);
    if (got.length >= count || span > 800 * DAY) return got.slice(0, count);
    span *= 4;
  }
}

/**
 * Each occurrence becomes its run (matched by scheduleId + plannedStart) or, with no run,
 * `missed` when plannedStart + grace < now, else `planned`. `parked` and every other status come from the run.
 */
export function mergeRuns(occurrences: Occurrence[], runs: Run[], now: string, opts: { graceMin?: number } = {}): Item[] {
  const grace = (opts.graceMin ?? 15) * MIN;
  const nowMs = Date.parse(now);
  const runByKey = new Map<string, Run>();
  for (const r of runs) if (r.scheduleId && r.plannedStart) runByKey.set(`${r.scheduleId}@${Date.parse(r.plannedStart)}`, r);
  return occurrences
    .map((o): Item => {
      const run = runByKey.get(`${o.scheduleId}@${Date.parse(o.plannedStart)}`);
      if (run) return { ...run };
      return { ...o, status: Date.parse(o.plannedStart) + grace < nowMs ? "missed" : "planned" };
    })
    .sort(byStart);
}

// ---------- words ----------

function clock(h: number, m: number): string {
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "Central" for America/Chicago: the generic zone name without " Time"; the IANA name when Intl has none. */
export function zoneWord(tz: string): string {
  try {
    const name = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longGeneric" })
      .formatToParts(new Date(0))
      .find((p) => p.type === "timeZoneName")?.value;
    if (name && !/^GMT/.test(name)) return name.replace(/ Time$/, "");
  } catch {
    // fall through
  }
  return tz;
}

/** Words for a schedule, e.g. "Daily 4:44 AM Central", "Weekly Mon 9:00 AM Central", "Manual". */
export function describeSchedule(s: Schedule): string {
  const zone = zoneWord(s.tz);
  if (s.type === "manual") return "Manual";
  if (s.type === "once") {
    if (!s.runAt) return "Once";
    const t = Date.parse(s.runAt);
    const l = localParts(t, s.tz);
    const date = new Intl.DateTimeFormat("en-US", { timeZone: s.tz, weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(t);
    return `Once ${date}, ${clock(l.h, l.mi)} ${zone}`;
  }
  let rule: Rule | null;
  try {
    rule = ruleOf(s);
  } catch {
    rule = null;
  }
  if (!rule) return `Recurring ${s.cron ?? s.rrule ?? ""} ${zone}`.replace(/\s+/g, " ").trim();
  const times = rule.times.length <= 3 ? rule.times.map(([h, m]) => clock(h, m)).join(", ") : `${rule.times.length} times a day`;
  if (rule.kind === "daily") return `Daily ${times} ${zone}`;
  if (rule.kind === "weekly") return `Weekly ${rule.dows.map((d) => DOW_WORD[d]).join(", ")} ${times} ${zone}`;
  return `Recurring (${s.cron ?? s.rrule}) ${times} ${zone}`;
}
