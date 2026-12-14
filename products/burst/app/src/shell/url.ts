// SPDX-License-Identifier: AGPL-3.0-only
// Start-up query parameters (B04): `week=YYYY-MM-DD` (any date: its Mon–Sun week is shown) and `now=<ISO-8601>`
// (pins the app clock). B05: `view=day|week|month`, `date=YYYY-MM-DD` (the Day shown, or the month holding it) and
// `lanes=off|agent|device`.
import { isDate, mondayOf } from "../data/time";
import type { Lanes, ShellState, View } from "./store";

export interface StartParams {
  week: string | null;
  now: string | null;
  view?: View;
  date?: string;
  lanes?: Lanes;
}

const VIEWS: View[] = ["day", "week", "month"];
const LANES: Lanes[] = ["off", "agent", "device"];

export function parseStart(search: string): StartParams {
  const q = new URLSearchParams(search);
  const week = q.get("week");
  const now = q.get("now");
  const nowMs = now ? Date.parse(now) : NaN;
  const out: StartParams = {
    week: isDate(week) ? mondayOf(week) : null,
    now: Number.isNaN(nowMs) ? null : new Date(nowMs).toISOString(),
  };
  const view = q.get("view") as View | null;
  if (view && VIEWS.includes(view)) out.view = view;
  const date = q.get("date");
  if (isDate(date)) out.date = date;
  const lanes = q.get("lanes") as Lanes | null;
  if (lanes && LANES.includes(lanes)) out.lanes = lanes;
  return out;
}

/** The start state from the params: `date` wins over `week`; with only `week`, the date is now's when in it, else its Monday. */
export function applyStart(s: ShellState, p: StartParams): ShellState {
  const next: ShellState = { ...s };
  if (p.view) next.view = p.view;
  if (p.lanes) next.lanes = p.lanes;
  if (p.date) {
    next.date = p.date;
    next.week = mondayOf(p.date);
  } else if (p.week) {
    next.week = p.week;
    if (mondayOf(s.date) !== p.week) next.date = p.week;
  }
  return next;
}
