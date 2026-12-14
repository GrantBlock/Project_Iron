// SPDX-License-Identifier: AGPL-3.0-only
// Start-up query parameters (B04): `week=YYYY-MM-DD` (any date: its Mon–Sun week is shown) and `now=<ISO-8601>`
// (pins the app clock). B05 adds `view` and `date` here.
import { isDate, mondayOf } from "../data/time";

export interface StartParams {
  week: string | null;
  now: string | null;
}

export function parseStart(search: string): StartParams {
  const q = new URLSearchParams(search);
  const week = q.get("week");
  const now = q.get("now");
  const nowMs = now ? Date.parse(now) : NaN;
  return {
    week: isDate(week) ? mondayOf(week) : null,
    now: Number.isNaN(nowMs) ? null : new Date(nowMs).toISOString(),
  };
}
