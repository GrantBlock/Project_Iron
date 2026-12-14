// SPDX-License-Identifier: AGPL-3.0-only
// From data to planner blocks (B04), shared by Week and, later, Day / Lanes (B05): merge occurrences with runs
// (B03's mergeRuns, plus the runs no occurrence predicts: manual, retry, wake), place each block on its local day and
// minute, and lay overlapping blocks of one day side by side.
import { mergeRuns, type Item, type Occurrence, type Run, type RunStatus, type Schedule } from "../model";
import { localOf, startOfDay, addDays, VIEW_TZ } from "./time";

const MIN = 60_000;
/** Duration used when neither an end nor the schedule's expected duration is known (contract B04). */
export const DEFAULT_DURATION_MIN = 15;

export interface Block {
  /** The run id, or `occ:<scheduleId>@<plannedStart>` for an occurrence with no run. */
  id: string;
  run: Run | null;
  status: RunStatus;
  agentId: string;
  deviceId: string;
  scheduleId?: string;
  /** Start and end instants, ms. */
  start: number;
  end: number;
  /** Local date of the start and minutes since local midnight (wall clock). */
  date: string;
  minute: number;
  /** Minutes drawn on that day (clipped at local midnight). */
  minutes: number;
  /** Side-by-side position: lane index and lane count of its overlap group. */
  lane: number;
  lanes: number;
  /** B05: true for the part of a block that crosses local midnight, drawn from 00:00 of the next day. */
  cont?: boolean;
}

const isRun = (i: Item): i is Run => "id" in i;

/** mergeRuns plus every run that matched no occurrence, sorted by start. */
export function mergeAll(occurrences: Occurrence[], runs: Run[], now: string): Item[] {
  const merged = mergeRuns(occurrences, runs, now);
  const used = new Set(merged.filter(isRun).map((r) => r.id));
  const extra = runs.filter((r) => !used.has(r.id) && (r.startedAt ?? r.plannedStart));
  return [...merged, ...extra].sort((a, b) => Date.parse(startIso(a)) - Date.parse(startIso(b)) || idOf(a).localeCompare(idOf(b)));
}

const startIso = (i: Item): string => (isRun(i) ? (i.startedAt ?? i.plannedStart)! : i.plannedStart);
export const idOf = (i: Item): string => (isRun(i) ? i.id : `occ:${i.scheduleId}@${i.plannedStart}`);

/** Start/end of an item: start = startedAt ?? plannedStart; end = endedAt, else start + expected duration (running: at least now). */
export function spanOf(i: Item, schedules: Map<string, Schedule>, nowMs: number): { start: number; end: number } {
  const start = Date.parse(startIso(i));
  if (!isRun(i)) return { start, end: Date.parse(i.plannedEnd) };
  if (i.endedAt) return { start, end: Math.max(start, Date.parse(i.endedAt)) };
  const expected = schedules.get(i.scheduleId ?? "")?.expectedDurationMin ?? DEFAULT_DURATION_MIN;
  const end = start + expected * MIN;
  return { start, end: i.status === "running" ? Math.max(end, nowMs) : end };
}

/**
 * Blocks of the given local dates, laid out per day. `minMinutes` is the drawn minimum height in minutes (8 px at the
 * row scale), used so short blocks that look overlapping are also put side by side.
 */
export function buildBlocks(
  items: Item[],
  schedules: Schedule[],
  dates: string[],
  nowMs: number,
  opts: { minMinutes?: number; tz?: string; layout?: boolean } = {},
): Block[] {
  const tz = opts.tz ?? VIEW_TZ;
  const minMin = opts.minMinutes ?? 0;
  const sch = new Map(schedules.map((s) => [s.id, s]));
  const shown = new Set(dates);
  const out: Block[] = [];
  for (const i of items) {
    const { start, end } = spanOf(i, sch, nowMs);
    const { date, minute } = localOf(start, tz);
    const base = { id: idOf(i), run: isRun(i) ? i : null, status: i.status, agentId: i.agentId, deviceId: i.deviceId, scheduleId: i.scheduleId, start, end };
    if (shown.has(date)) {
      const dayEnd = startOfDay(addDays(date, 1), tz);
      out.push({ ...base, date, minute, minutes: Math.max(0, (Math.min(end, dayEnd) - start) / MIN), lane: 0, lanes: 1 });
    }
    // B05 r2: continue the block on every shown day after its start day that it still covers (also > 24 h, and
    // also when the start day itself is not shown, e.g. a Sunday-night run viewed on Monday).
    for (const d of dates) {
      if (d <= date) continue;
      const from = startOfDay(d, tz);
      if (end <= from) continue;
      const to = startOfDay(addDays(d, 1), tz);
      out.push({ ...base, date: d, minute: 0, minutes: (Math.min(end, to) - from) / MIN, lane: 0, lanes: 1, cont: true });
    }
  }
  if (opts.layout !== false) for (const d of dates) layoutSideBySide(out.filter((b) => b.date === d), minMin);
  return out;
}

/** Overlap groups (transitive) get lanes: each block takes the first free lane; the group shares its lane count. */
export function layoutSideBySide(blocks: Block[], minMinutes = 0): void {
  const sorted = [...blocks].sort((a, b) => a.minute - b.minute || b.minutes - a.minutes || a.id.localeCompare(b.id));
  const bottom = (b: Block) => b.minute + Math.max(b.minutes, minMinutes);
  let group: Block[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -Infinity;
  const close = () => {
    for (const b of group) b.lanes = laneEnds.length;
    group = [];
    laneEnds = [];
  };
  for (const b of sorted) {
    if (b.minute >= groupEnd) {
      close();
      groupEnd = -Infinity;
    }
    let lane = laneEnds.findIndex((e) => e <= b.minute);
    if (lane < 0) lane = laneEnds.push(0) - 1;
    laneEnds[lane] = bottom(b);
    b.lane = lane;
    group.push(b);
    groupEnd = Math.max(groupEnd, bottom(b));
  }
  close();
}

/** Count of blocks per status (continuations are not counted again). */
export function countByStatus(blocks: Block[]): Record<string, number> {
  const c: Record<string, number> = {};
  for (const b of blocks) if (!b.cont) c[b.status] = (c[b.status] ?? 0) + 1;
  return c;
}

/** B05 lanes: one column per agent or per device. */
export type LaneDim = "agent" | "device";
export const laneOf = (b: Block, dim: LaneDim): string => (dim === "agent" ? b.agentId : b.deviceId);

/** The lane ids (sorted) of the blocks that start in the window; continuations add none. */
export function laneIds(blocks: Block[], dim: LaneDim): string[] {
  return [...new Set(blocks.filter((b) => !b.cont).map((b) => laneOf(b, dim)))].sort();
}

/**
 * Copies of the blocks laid out side by side within each (day, lane): `lane`/`lanes` are positions inside the lane
 * column. Continuations whose lane is not among `ids` are left out.
 */
export function layoutInLanes(blocks: Block[], dim: LaneDim, ids: string[], minMinutes = 0): Block[] {
  const known = new Set(ids);
  const out = blocks.filter((b) => known.has(laneOf(b, dim))).map((b) => ({ ...b, lane: 0, lanes: 1 }));
  const groups = new Map<string, Block[]>();
  for (const b of out) {
    const k = `${b.date}|${laneOf(b, dim)}`;
    groups.set(k, [...(groups.get(k) ?? []), b]);
  }
  for (const g of groups.values()) layoutSideBySide(g, minMinutes);
  return out;
}

/** B05 Month: blocks per date (continuations left out), each day sorted by start. */
export function blocksByDate(blocks: Block[]): Map<string, Block[]> {
  const m = new Map<string, Block[]>();
  for (const b of blocks) if (!b.cont) m.set(b.date, [...(m.get(b.date) ?? []), b]);
  for (const list of m.values()) list.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  return m;
}
