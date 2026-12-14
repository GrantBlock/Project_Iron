// SPDX-License-Identifier: AGPL-3.0-only
// The mini month (B06): a Monday-first grid of whole weeks covering one month. It opens on the month of the shown
// week (the week's Thursday decides, as in ISO weeks); ‹ › page months without moving the planner. Clicking a date
// moves the planner to the week that holds it.
import { useEffect, useState } from "react";
import { addDays, mondayOf } from "../data/time";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

const monthOf = (date: string) => date.slice(0, 7);
function shiftMonth(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

/** The dates of the Mon–Sun weeks covering the month `ym` (YYYY-MM). */
export function monthGrid(ym: string): string[] {
  const first = `${ym}-01`;
  const last = addDays(`${shiftMonth(ym, 1)}-01`, -1);
  const out: string[] = [];
  for (let d = mondayOf(first); d <= addDays(mondayOf(last), 6); d = addDays(d, 1)) out.push(d);
  return out;
}

export function MiniMonth(props: { week: string; today: string; onPick: (date: string) => void }) {
  const home = monthOf(addDays(props.week, 3));
  const [ym, setYm] = useState(home);
  useEffect(() => setYm(home), [home]);
  const weekEnd = addDays(props.week, 6);
  const [y, m] = ym.split("-").map(Number);
  return (
    <div className="mini-month" data-testid="mini-month" aria-label="Mini month">
      <div className="mini-head">
        <span className="mini-title">{MONTHS[m - 1]} {y}</span>
        <button type="button" className="ctl icon mini-nav" aria-label="Previous month" onClick={() => setYm(shiftMonth(ym, -1))}>‹</button>
        <button type="button" className="ctl icon mini-nav" aria-label="Next month" onClick={() => setYm(shiftMonth(ym, 1))}>›</button>
      </div>
      <div className="mini-grid" role="grid">
        {WEEKDAYS.map((w, i) => (
          <span key={i} className="mini-wd" aria-hidden="true">{w}</span>
        ))}
        {monthGrid(ym).map((d) => {
          const inWeek = d >= props.week && d <= weekEnd;
          return (
            <button
              key={d}
              type="button"
              className={`mini-day${monthOf(d) === ym ? "" : " out"}${inWeek ? " in-week" : ""}${d === props.today ? " today" : ""}`}
              data-testid="mini-day"
              data-date={d}
              aria-label={d}
              aria-current={d === props.today ? "date" : undefined}
              onClick={() => props.onPick(d)}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}
