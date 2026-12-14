// SPDX-License-Identifier: AGPL-3.0-only
// The Day view (B05): one Central day, 24 equal hour rows (15-minute lines), the now-line on the day of the clock, the
// Week view's block rules (side by side on overlap), and Lanes Off | Agent | Device as one column per agent or device.
// A block that crosses in from the day before is continued from 00:00 (not counted as this day's block).
import { useEffect, useRef } from "react";
import { laneIds } from "../data/blocks";
import { dayLabel, localOf, mondayOf } from "../data/time";
import { HOUR_PX, conflictsByRun, covers, dayBlocks, type ShellState, type Store } from "../shell/store";
import { DayColumn, HourRows, lanesFor } from "./columns";
import { useWeekEvents } from "../events/EventsLayer";

export function DayView({ s, store }: { s: ShellState; store: Store }) {
  const blocks = dayBlocks(s);
  const agents = new Map(s.data.agents.map((a) => [a.id, a]));
  const devices = new Map(s.data.devices.map((d) => [d.id, d]));
  const now = localOf(Date.parse(s.now));
  const body = useRef<HTMLDivElement>(null);
  const select = (id: string) => store.set({ selectedRunId: id });
  const events = useWeekEvents(mondayOf(s.date)); // B10: personal events layer
  const ids = s.lanes === "off" ? [] : laneIds(blocks, s.lanes);
  const lanes = s.lanes === "off" ? null : lanesFor(blocks, s.lanes, ids);
  const laneName = (id: string) => (s.lanes === "agent" ? agents.get(id)?.name : devices.get(id)?.name) ?? id;

  const scrolledFor = useRef<string | null>(null);
  const ready = covers(s.data, [s.date]);
  useEffect(() => {
    if (!ready || !body.current || scrolledFor.current === s.date) return;
    scrolledFor.current = s.date;
    const own = blocks.filter((b) => !b.cont);
    const first = own.length ? Math.min(...own.map((b) => b.minute)) : 6 * 60;
    body.current.scrollTop = Math.max(0, (first / 60 - 1) * HOUR_PX);
  }, [ready, s.date, blocks]);

  return (
    <section className="week day" aria-label="Day" data-testid="day-view">
      <div className="week-head">
        <div className="gutter" />
        {lanes ? (
          ids.map((id) => (
            <div key={id} className="day-head lane-head" title={laneName(id)}>
              {laneName(id)}
            </div>
          ))
        ) : (
          <div className={`day-head${s.date === now.date ? " today" : ""}`}>{dayLabel(s.date)}</div>
        )}
      </div>
      <div className="week-body" ref={body}>
        <div className="week-grid" style={{ height: 24 * HOUR_PX }}>
          <HourRows />
          <div className="week-cols">
            <DayColumn date={s.date} blocks={blocks} lanes={lanes} agents={agents} selectedId={s.selectedRunId} onSelect={select} conflicts={conflictsByRun(s)}
              nowMinute={s.date === now.date ? now.minute : null} laneName={laneName} events={events.get(s.date)} />
          </div>
        </div>
        {s.data.status === "error" ? <p className="view-note" role="status">Not connected: {s.data.error}</p> : null}
      </div>
    </section>
  );
}
