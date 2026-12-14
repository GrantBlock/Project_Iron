// SPDX-License-Identifier: AGPL-3.0-only
// The Month view (B05): a Monday-start grid of whole weeks covering the month, one cell per date with counts per
// status (✓ succeeded · ✗ failed · ⚠ missed, then the others) and the first 3 blocks by start. Clicking a cell opens
// the Day of that date. Counts and blocks are the same merged set as Week and Day.
import type { KeyboardEvent } from "react";
import { blocksByDate } from "../data/blocks";
import { clockLabel, dateWords, localOf, monthGrid } from "../data/time";
import { blocksOf, conflictsByRun, viewPatch, type ShellState, type Store } from "../shell/store";
import { ConflictBadge, STATUS_WORD } from "./columns";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** Order and mark of the per-status counts. */
const COUNT_MARK: [string, string][] = [
  ["succeeded", "✓"], ["failed", "✗"], ["missed", "⚠"], ["running", "●"], ["queued", "…"],
  ["planned", "○"], ["parked", "‖"], ["cancelled", "⊘"], ["skipped", "–"],
];

export function MonthView({ s, store }: { s: ShellState; store: Store }) {
  const dates = monthGrid(s.date);
  const byDate = blocksByDate(blocksOf(s, dates, { layout: false }));
  const agents = new Map(s.data.agents.map((a) => [a.id, a]));
  const month = s.date.slice(0, 7);
  const byRun = conflictsByRun(s);
  const today = localOf(Date.parse(s.now)).date;
  const open = (date: string) => store.set({ ...viewPatch({ ...s, date }, "day"), date });
  // Clicking a block opens the Day of its date with the block selected, so the run detail panel (B07) shows it.
  const select = (date: string, id: string) => store.set({ ...viewPatch({ ...s, date }, "day"), date, selectedRunId: id });
  const key = (date: string) => (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open(date);
    }
  };

  return (
    <section className="month" aria-label="Month" data-testid="month-view">
      <div className="month-head">
        {WEEKDAYS.map((w) => (
          <div key={w} className="month-wd">{w}</div>
        ))}
      </div>
      <div className="month-grid" style={{ gridTemplateRows: `repeat(${dates.length / 7}, minmax(0, 1fr))` }}>
        {dates.map((d) => {
          const list = byDate.get(d) ?? [];
          const counts = new Map<string, number>();
          for (const b of list) counts.set(b.status, (counts.get(b.status) ?? 0) + 1);
          const cls = `month-cell${d.slice(0, 7) !== month ? " other" : ""}${d === today ? " today" : ""}`;
          return (
            <div key={d} className={cls} data-testid="month-cell" data-date={d} role="button" tabIndex={0}
              aria-label={cellLabel(d, counts)} onClick={() => open(d)} onKeyDown={key(d)}>
              <div className="month-top">
                <b className="month-day">{Number(dateWords(d).day)}</b>
                <span className="month-counts">
                  {COUNT_MARK.filter(([st]) => counts.has(st)).map(([st, mark]) => (
                    <span key={st} className="month-count" data-testid="month-count" data-status={st} title={`${counts.get(st)} ${STATUS_WORD[st] ?? st}`}>
                      {mark} {counts.get(st)}
                    </span>
                  ))}
                </span>
              </div>
              {list.slice(0, 3).map((b) => {
                const name = agents.get(b.agentId)?.name ?? b.agentId;
                return (
                  <span key={b.id} className="month-block" data-testid="block" data-run-id={b.id} data-status={b.status} data-agent={b.agentId}
                    style={{ ["--agent" as string]: agents.get(b.agentId)?.colour ?? "var(--t3)" }} title={`${name}, ${STATUS_WORD[b.status] ?? b.status}, ${clockLabel(b.minute)}`}
                    onClick={(e) => { e.stopPropagation(); select(d, b.id); }}>
                    {clockLabel(b.minute)} {name}
                    {byRun.get(b.id) ? <ConflictBadge list={byRun.get(b.id)!} /> : null}
                  </span>
                );
              })}
              {list.length > 3 ? <span className="month-more">+{list.length - 3} more</span> : null}
            </div>
          );
        })}
      </div>
      {s.data.status === "error" ? <p className="view-note" role="status">Not connected: {s.data.error}</p> : null}
    </section>
  );
}

/** Cell label for screen readers: long date, then the counts, e.g. "Open Mon Dec 14, 2 succeeded, 1 failed". */
function cellLabel(date: string, counts: Map<string, number>): string {
  const w = dateWords(date);
  const parts = COUNT_MARK.filter(([st]) => counts.has(st)).map(([st]) => `${counts.get(st)} ${STATUS_WORD[st] ?? st}`);
  return [`Open ${w.weekday} ${w.month} ${Number(w.day)}`, ...parts].join(", ");
}
