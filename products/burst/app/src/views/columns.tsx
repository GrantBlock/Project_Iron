// SPDX-License-Identifier: AGPL-3.0-only
// Pieces shared by the Week and Day views (B05, from B04's Week view): the block, the 24 hour rows and one day column,
// which with Lanes on holds one lane per agent or device (`data-testid="lane"`), blocks side by side within a lane.
import type { Agent } from "../model";
import { layoutInLanes, laneOf, type Block, type LaneDim } from "../data/blocks";
import { clockLabel, hourLabel } from "../data/time";
import { HOUR_PX, MIN_BLOCK_PX } from "../shell/store";
import type { EventInstance } from "../data/caldav";
import { DayEvents } from "../events/EventsLayer";

export const HOURS = Array.from({ length: 24 }, (_, h) => h);
export const STATUS_WORD: Record<string, string> = {
  planned: "Planned", queued: "Queued", running: "Running", succeeded: "Succeeded", failed: "Failed",
  cancelled: "Cancelled", skipped: "Skipped", missed: "Missed", parked: "Parked",
};
const MIN_MINUTES = (MIN_BLOCK_PX / HOUR_PX) * 60;

export function BlockView({ b, agent, selected, onSelect, tight }: { b: Block; agent: Agent | undefined; selected: boolean; onSelect: (id: string) => void; tight?: boolean }) {
  // In a lane (narrow columns) blocks keep a 1 px gap instead of 4 px; .lane .block also drops the padding.
  const gap = tight ? 1 : 4;
  const top = (b.minute / 60) * HOUR_PX;
  const height = Math.max(MIN_BLOCK_PX, (b.minutes / 60) * HOUR_PX);
  const name = agent?.name ?? b.agentId;
  const label = `${name}, ${STATUS_WORD[b.status] ?? b.status}, ${b.cont ? "continued from the day before" : clockLabel(b.minute)}`;
  return (
    <button
      type="button"
      className={`block${b.cont ? " cont" : ""}`}
      // A continuation (the part after local midnight) is not a block of this day: it has its own test id.
      data-testid={b.cont ? "block-continued" : "block"}
      data-run-id={b.id}
      data-status={b.status}
      data-agent={b.agentId}
      aria-pressed={selected}
      aria-label={label}
      title={label}
      style={{
        top,
        height,
        left: `calc(${(b.lane / b.lanes) * 100}% + ${gap / 2}px)`,
        width: `calc(${100 / b.lanes}% - ${gap}px)`,
        ["--agent" as string]: agent?.colour ?? "var(--t3)",
      }}
      onClick={() => onSelect(b.id)}
    >
      {height >= 18 ? (
        <span className="block-text">
          <b>{name}</b> {b.cont ? "…" : clockLabel(b.minute)}
        </span>
      ) : null}
    </button>
  );
}

export function HourRows() {
  return (
    <>
      {HOURS.map((h) => (
        <div key={h} className="hour-row" data-testid="hour-row" data-hour={h} style={{ top: h * HOUR_PX, height: HOUR_PX }}>
          <span className="hour-label">{h === 0 ? "" : hourLabel(h)}</span>
        </div>
      ))}
    </>
  );
}

export interface LaneSet {
  dim: LaneDim;
  ids: string[];
  /** All blocks of the view laid out within their (day, lane). */
  blocks: Block[];
}

/** Lanes for the given blocks, or null when Lanes is Off. */
export function lanesFor(blocks: Block[], lanes: "off" | LaneDim, ids: string[]): LaneSet | null {
  if (lanes === "off") return null;
  return { dim: lanes, ids, blocks: layoutInLanes(blocks, lanes, ids, MIN_MINUTES) };
}

export function DayColumn(props: {
  date: string;
  blocks: Block[];
  lanes: LaneSet | null;
  agents: Map<string, Agent>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  nowMinute: number | null;
  laneName?: (id: string) => string;
  /** B10: personal events of this day, drawn behind the blocks (not clickable). */
  events?: EventInstance[];
}) {
  const { date, agents, selectedId, onSelect } = props;
  const draw = (list: Block[], tight = false) =>
    list.map((b) => <BlockView key={`${b.id}${b.cont ? ":cont" : ""}`} b={b} agent={agents.get(b.agentId)} selected={selectedId === b.id} onSelect={onSelect} tight={tight} />);
  const L = props.lanes;
  return (
    <div className={`day-col${props.nowMinute !== null ? " today" : ""}`} data-testid="day-col" data-date={date}>
      <DayEvents items={props.events} />
      {L ? (
        <div className="lanes">
          {L.ids.map((id) => (
            <div key={id} className="lane" data-testid="lane" data-lane-id={id} title={props.laneName?.(id) ?? id}>
              {draw(L.blocks.filter((b) => b.date === date && laneOf(b, L.dim) === id), true)}
            </div>
          ))}
        </div>
      ) : (
        draw(props.blocks.filter((b) => b.date === date))
      )}
      {props.nowMinute !== null ? <div className="now-line" data-testid="now-line" style={{ top: (props.nowMinute / 60) * HOUR_PX }} aria-hidden="true" /> : null}
    </div>
  );
}
