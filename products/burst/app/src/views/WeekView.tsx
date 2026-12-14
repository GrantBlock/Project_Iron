// SPDX-License-Identifier: AGPL-3.0-only
// The Week view (B04), after the week planner of the prototype: 7 day columns Monday to Sunday, 24 equal hour rows
// (15-minute lines) in Central time, the now-line in the week that holds the clock, and one block per run or
// occurrence, side by side where they overlap. Colours and lines come from shell.css tokens.
import { useEffect, useRef } from "react";
import type { Agent } from "../model";
import type { Block } from "../data/blocks";
import { clockLabel, dateWords, hourLabel, localOf, weekDates } from "../data/time";
import { HOUR_PX, MIN_BLOCK_PX, weekBlocks, type ShellState, type Store } from "../shell/store";
import { DayEvents, useWeekEvents } from "../events/EventsLayer";

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const STATUS_WORD: Record<string, string> = {
  planned: "Planned", queued: "Queued", running: "Running", succeeded: "Succeeded", failed: "Failed",
  cancelled: "Cancelled", skipped: "Skipped", missed: "Missed", parked: "Parked",
};

function BlockView({ b, agent, selected, onSelect }: { b: Block; agent: Agent | undefined; selected: boolean; onSelect: (id: string) => void }) {
  const top = (b.minute / 60) * HOUR_PX;
  const height = Math.max(MIN_BLOCK_PX, (b.minutes / 60) * HOUR_PX);
  const name = agent?.name ?? b.agentId;
  const label = `${name}, ${STATUS_WORD[b.status] ?? b.status}, ${clockLabel(b.minute)}`;
  return (
    <button
      type="button"
      className="block"
      data-testid="block"
      data-run-id={b.id}
      data-status={b.status}
      data-agent={b.agentId}
      aria-pressed={selected}
      aria-label={label}
      title={label}
      style={{
        top,
        height,
        left: `calc(${(b.lane / b.lanes) * 100}% + 2px)`,
        width: `calc(${100 / b.lanes}% - 4px)`,
        ["--agent" as string]: agent?.colour ?? "var(--t3)",
      }}
      onClick={() => onSelect(b.id)}
    >
      {height >= 18 ? (
        <span className="block-text">
          <b>{name}</b> {clockLabel(b.minute)}
        </span>
      ) : null}
    </button>
  );
}

export function WeekView({ s, store }: { s: ShellState; store: Store }) {
  const dates = weekDates(s.week);
  const blocks = weekBlocks(s);
  const agents = new Map(s.data.agents.map((a) => [a.id, a]));
  const now = localOf(Date.parse(s.now));
  const body = useRef<HTMLDivElement>(null);
  const select = (id: string) => store.set({ selectedRunId: id });
  const events = useWeekEvents(s.week); // B10: personal events layer

  // Open scrolled to an hour before the earliest block of the week (or 6 AM), once per week shown.
  const scrolledFor = useRef<string | null>(null);
  const ready = s.data.loadedWeek === s.week;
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
          {HOURS.map((h) => (
            <div key={h} className="hour-row" data-testid="hour-row" data-hour={h} style={{ top: h * HOUR_PX, height: HOUR_PX }}>
              <span className="hour-label">{h === 0 ? "" : hourLabel(h)}</span>
            </div>
          ))}
          <div className="week-cols">
            {dates.map((d) => (
              <div key={d} className={`day-col${d === now.date ? " today" : ""}`} data-testid="day-col" data-date={d}>
                <DayEvents items={events.get(d)} />
                {blocks
                  .filter((b) => b.date === d)
                  .map((b) => (
                    <BlockView key={b.id} b={b} agent={agents.get(b.agentId)} selected={s.selectedRunId === b.id} onSelect={select} />
                  ))}
                {d === now.date ? <div className="now-line" data-testid="now-line" style={{ top: (now.minute / 60) * HOUR_PX }} aria-hidden="true" /> : null}
              </div>
            ))}
          </div>
        </div>
        {s.data.status === "error" ? <p className="view-note" role="status">Not connected: {s.data.error}</p> : null}
      </div>
    </section>
  );
}
