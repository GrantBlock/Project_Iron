// SPDX-License-Identifier: AGPL-3.0-only
// Calendar helpers for the views (B04): viewer time zone America/Chicago (A; a viewer tz setting comes later), local
// dates as "YYYY-MM-DD", weeks Monday to Sunday (O6). Local dates are plain calendar arithmetic on Date.UTC; instants
// are converted with the model's Intl helpers, so DST days keep their local clock times.
import { localParts, zonedToUtc } from "../model";

export const VIEW_TZ = "America/Chicago";
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date "YYYY-MM-DD". */
export function isDate(s: string | null | undefined): s is string {
  const m = s ? DATE_RE.exec(s) : null;
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

const toUtcDay = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUtcDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

export const addDays = (date: string, n: number): string => fromUtcDay(toUtcDay(date) + n * DAY);

/** The Monday of the week containing date. */
export function mondayOf(date: string): string {
  const wd = new Date(toUtcDay(date)).getUTCDay(); // 0 = Sunday
  return addDays(date, -((wd + 6) % 7));
}

/** The 7 dates Monday..Sunday of the week starting at monday. */
export const weekDates = (monday: string): string[] => [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i));

/** Local date and minutes since local midnight (wall clock, 0..1439) of an instant. */
export function localOf(ms: number, tz = VIEW_TZ): { date: string; minute: number } {
  const p = localParts(ms, tz);
  return { date: `${p.y}-${pad(p.m)}-${pad(p.d)}`, minute: p.h * 60 + p.mi };
}

/** UTC instant of local midnight starting date. */
export function startOfDay(date: string, tz = VIEW_TZ): number {
  const [y, m, d] = date.split("-").map(Number);
  return zonedToUtc(y, m, d, 0, 0, tz);
}

/** The UTC window [from, to) of the dates first..last (inclusive), as ISO strings. */
export function windowOf(first: string, last: string, tz = VIEW_TZ): { from: string; to: string } {
  return { from: new Date(startOfDay(first, tz)).toISOString(), to: new Date(startOfDay(addDays(last, 1), tz)).toISOString() };
}

const SHORT = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });
/** "Mon", "Dec", "14", "2026" of a local date. */
export function dateWords(date: string): { weekday: string; month: string; day: string; year: string } {
  const p = Object.fromEntries(SHORT.formatToParts(new Date(toUtcDay(date))).map((x) => [x.type, x.value]));
  return { weekday: p.weekday, month: p.month, day: p.day, year: p.year };
}

/** "Dec 14 – 20, 2026", "Dec 28, 2026 – Jan 3, 2027". */
export function weekLabel(monday: string): string {
  const a = dateWords(monday);
  const b = dateWords(addDays(monday, 6));
  if (a.year !== b.year) return `${a.month} ${a.day}, ${a.year} – ${b.month} ${b.day}, ${b.year}`;
  if (a.month !== b.month) return `${a.month} ${a.day} – ${b.month} ${b.day}, ${b.year}`;
  return `${a.month} ${a.day} – ${b.day}, ${b.year}`;
}

/** "12 AM", "4 AM", "12 PM", "11 PM". */
export const hourLabel = (h: number): string => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;

/** "4:44 AM" of a minute of the day. */
export const clockLabel = (minute: number): string => {
  const h = Math.floor(minute / 60), m = minute % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${h < 12 ? "AM" : "PM"}`;
};

/** B05: the Mon-start grid of whole weeks covering the month of date (28–42 dates, first a Monday, last a Sunday). */
export function monthGrid(date: string): string[] {
  const first = `${date.slice(0, 7)}-01`;
  const [y, m] = first.split("-").map(Number);
  const last = fromUtcDay(Date.UTC(y, m, 0));
  const out: string[] = [];
  for (let d = mondayOf(first); d <= addDays(mondayOf(last), 6); d = addDays(d, 1)) out.push(d);
  return out;
}

/** B05: "YYYY-MM-DD" of the same day n months later (clamped to the month's last day). */
export function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return fromUtcDay(Date.UTC(y, m - 1 + n, Math.min(d, last)));
}

/** B05: "Wed, Dec 16, 2026". */
export function dayLabel(date: string): string {
  const w = dateWords(date);
  return `${w.weekday}, ${w.month} ${w.day}, ${w.year}`;
}

const MONTH_FMT = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
/** B05: "December 2026". */
export const monthLabel = (date: string): string => MONTH_FMT.format(new Date(toUtcDay(date)));
