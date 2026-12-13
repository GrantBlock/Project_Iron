// SPDX-License-Identifier: AGPL-3.0-only
// T6: the time on a clip row, in the prototype's words (test/T6-CONTRACT.md section 5, A): "now" under a minute (and for a
// time in the future), "N min", "N h", "Yesterday" from 24 h to under 48 h, then "N d"; "" for text that is not a date.

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export function relativeTime(iso: string, now: number | Date): string {
  const at = Date.parse(iso);
  const ref = typeof now === "number" ? now : now.getTime();
  if (!Number.isFinite(at) || !Number.isFinite(ref)) return "";
  const diff = ref - at;
  if (diff < MIN) return "now";
  if (diff < HOUR) return `${Math.floor(diff / MIN)} min`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)} h`;
  if (diff < 2 * DAY) return "Yesterday";
  return `${Math.floor(diff / DAY)} d`;
}
