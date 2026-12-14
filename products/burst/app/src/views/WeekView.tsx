// SPDX-License-Identifier: AGPL-3.0-only
// The Week view (B04), after the week planner of the prototype: 7 day columns Monday to Sunday, 24 equal hour rows
// (15-minute lines) in Central time, the now-line in the week that holds the clock, and one block per run or
// occurrence, side by side where they overlap. Colours and lines come from shell.css tokens. B05: Lanes (agent or
// device) inside each day column; shared pieces in ./columns.
import { useEffect, useRef } from "react";
import { laneIds } from "../data/blocks";
import { dateWords, localOf, weekDates } from "../data/time";
import { HOUR_PX, conflictsByRun, covers, weekBlocks, type ShellState, type Store } from "../shell/store";
import { DayColumn, HourRows, lanesFor } from "./columns";
import { useWeekEvents } from "../events/EventsLayer";

export function WeekView({ s, store }: { s: ShellState; store: Store }) {
  const dates = weekDates(s.week);
  const blocks = weekBlocks(s);
  const agents = new Map(s.data.agents.map((a) => [a.id, a]));
  const now = localOf(Date.parse(s.now));
  const body = useRef<HTMLDivElement>(null);
  const select = (id: string) => store.set({ selectedRunId: id });
  const lanes = s.lanes === "off" ? null : lanesFor(blocks, s.lanes, laneIds(blocks, s.lanes));
  const laneName = (id: string) => (s.lanes === "agent" ? agents.get(id)?.name : s.data.devices.find((d) => d.id === id)?.name) ?? id;
  const events = useWeekEvents(s.week); // B10: personal events layer

  // Open scrolled to an hour before the earliest block of the week (or 6 AM), once per week shown.
  const scrolledFor = useRef<string | null>(null);
  const ready = covers(s.data, dates);
  useEffect(() => {
    if (!ready || !body.current || scrolledFor.current === s.week) return;
    scrolledFor.current = s.week;
    const first = blocks.length ? Math.min(...blocks.map((b) => b.minute)) : 6 * 60;
    body.current.scrollTop = Math.max(0, (first / 60 - 1) * HOUR_PX);
  }, [ready, s.week, blocks]);

  return (
    <section className="week" aria-label="Week" data-testid="week-view">
      <div className="week-head">
        <div className="gutter" />
        {dates.map((d) => {
          const w = dateWords(d);
          return (
            <div key={d} className={`day-head${d === now.date ? " today" : ""}`}>
              <span>{w.weekday}</span> <b>{w.day}</b>
            </div>
          );
        })}
      </div>
      <div className="week-body" ref={body}>
        <div className="week-grid" style={{ height: 24 * HOUR_PX }}>
          <HourRows />
          <div className="week-cols">
            {dates.map((d) => (
              <DayColumn key={d} date={d} blocks={blocks} lanes={lanes} agents={agents} selectedId={s.selectedRunId} onSelect={select} conflicts={conflictsByRun(s)}
                nowMinute={d === now.date ? now.minute : null} laneName={laneName} events={events.get(d)} />
            ))}
          </div>
        </div>
        {s.data.status === "error" ? <p className="view-note" role="status">Not connected: {s.data.error}</p> : null}
      </div>
    </section>
  );
}
