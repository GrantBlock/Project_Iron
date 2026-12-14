// SPDX-License-Identifier: AGPL-3.0-only
// The shell's state (B01): one small external store read by the React frame (useSyncExternalStore) and by the
// read-only test hook window.__burst.state() (reference/HOOK.md). B06: filters, scope and this device (src/sidebar/),
// saved by src/shell/persist.ts.
// B04 adds the shown week, the clock (pinned by ?now=), the selected run and the loaded data (src/data/).
// B05 adds `date` (the Day shown, or the Month's anchor) and loads the window of the view (week, or the month grid).
import type { Agent, Conflict, Device, Occurrence, Run, Schedule } from "../model";
import { buildBlocks, countByStatus, mergeAll, type Block } from "../data/blocks";
import { addDays, localOf, monthGrid, mondayOf, weekDates } from "../data/time";
import { applyFilters, defaultFilters, filterKey, isUnfiltered, type Filters } from "../sidebar/filters";

export type View = "day" | "week" | "month";
export type Lanes = "off" | "agent" | "device";
export type Scope = "local" | "shared";
export type ColumnState = "expanded" | "collapsed";
export type ThemeLook = "light" | "dark";

export interface ShellState {
  theme: ThemeLook;
  view: View;
  lanes: Lanes;
  scope: Scope;
  columns: { left: ColumnState; right: ColumnState };
  /** Monday of the shown week, a local (Central) date. */
  week: string;
  /** B05: a local (Central) date: the Day shown, or the anchor of the Month shown. Day keeps `week` = its Monday. */
  date: string;
  /** The app clock (ISO); pinned by `?now=`, else ticking. */
  now: string;
  nowPinned: boolean;
  selectedRunId: string | null;
  data: DataState;
  /** B08: the live channel; null until it starts (no Netting, or before the first load). */
  live: "connected" | "reconnecting" | null;
  /** B06: the sidebar filters. */
  filters: Filters;
  /** B06: the device that counts as "this device" (Local scope); "" = the first device Netting lists (A). */
  thisDeviceId: string;
}

export type LoadStatus = "idle" | "loading" | "ready" | "error";

/** What the data layer has loaded. `runs` and `occurrences` are for the local dates `loaded` (`rangeOf`). */
export interface DataState {
  status: LoadStatus;
  error: string | null;
  devices: Device[];
  agents: Agent[];
  schedules: Schedule[];
  /** The local dates [first, last] the runs/occurrences below belong to (null before the first load). */
  loaded: { first: string; last: string } | null;
  runs: Run[];
  occurrences: Occurrence[];
  /** B09: the conflicts of the visible dates (`visibleOf`), from `GET /api/conflicts`. */
  conflicts: Conflict[];
}

export const emptyData = (): DataState => ({ status: "idle", error: null, devices: [], agents: [], schedules: [], loaded: null, runs: [], occurrences: [], conflicts: [] });

/** The mauve-gray accent (SPEC, B01); the same value as --accent in shell.css, in every theme. */
export const ACCENT = "#8F8793";

/** Defaults: Week (O6, A), Shared (O9), lanes Off (A), both sidebars expanded. */
export const defaultState = (theme: ThemeLook = "light", now: string = new Date().toISOString(), nowPinned = false): ShellState => ({
  theme,
  view: "week",
  lanes: "off",
  scope: "shared",
  columns: { left: "expanded", right: "expanded" },
  week: mondayOf(localOf(Date.parse(now)).date),
  date: localOf(Date.parse(now)).date,
  now,
  nowPinned,
  selectedRunId: null,
  data: emptyData(),
  live: null,
  filters: defaultFilters(),
  thisDeviceId: "",
});

/** B06: "this device": the configured id, else the first device of the loaded list (A), else "". */
export const thisDevice = (s: ShellState): string => s.thisDeviceId || s.data.devices[0]?.id || "";

/** B06: the filter context of a state (filters, scope, this device, agents for kinds). */
export const filterContext = (s: ShellState) => ({ filters: s.filters, scope: s.scope, thisDeviceId: thisDevice(s), agents: s.data.agents });

/** Rows of 60 minutes each are this many px tall (15-minute lines inside); the minimum block height is 8 px. */
export const HOUR_PX = 48;
export const MIN_BLOCK_PX = 8;

/**
 * B05: the local dates the view needs loaded: the month grid (Month), the week (Week) or the day (Day). Day and Week
 * also load the day before, so a run crossing midnight into the first shown day is continued from 00:00 (r1 must-fix).
 */
export function rangeOf(s: Pick<ShellState, "view" | "week" | "date">): { first: string; last: string } {
  if (s.view === "month") {
    const g = monthGrid(s.date);
    return { first: g[0], last: g[g.length - 1] };
  }
  if (s.view === "day") return { first: addDays(s.date, -1), last: s.date };
  return { first: addDays(s.week, -1), last: addDays(s.week, 6) };
}

/** B09: the local dates the view shows (no day before): Day = the date, Week = Mon–Sun, Month = the grid. */
export function visibleOf(s: Pick<ShellState, "view" | "week" | "date">): { first: string; last: string } {
  if (s.view === "month") {
    const g = monthGrid(s.date);
    return { first: g[0], last: g[g.length - 1] };
  }
  if (s.view === "day") return { first: s.date, last: s.date };
  return { first: s.week, last: addDays(s.week, 6) };
}

const conflictCache = new WeakMap<Conflict[], Map<string, Conflict[]>>();
/** B09: run id → the loaded conflicts it is part of (memoised on the list). */
export function conflictsByRun(s: ShellState): Map<string, Conflict[]> {
  const list = s.data.conflicts;
  let m = conflictCache.get(list);
  if (!m) {
    m = new Map();
    for (const c of list) for (const id of c.runIds) m.set(id, [...(m.get(id) ?? []), c]);
    conflictCache.set(list, m);
  }
  return m;
}

const shownCache = new WeakMap<DataState, Map<string, Conflict[]>>();
/** B09 (review r2 nit 1): the conflicts the sidebar lists and counts: those with at least one run the filters and
 *  scope let through (a conflict whose runs are all hidden is hidden too). */
export function shownConflicts(s: ShellState): Conflict[] {
  const ctx = filterContext(s);
  if (isUnfiltered(ctx)) return s.data.conflicts;
  const key = filterKey(ctx);
  let cache = shownCache.get(s.data);
  if (!cache) shownCache.set(s.data, (cache = new Map()));
  const hit = cache.get(key);
  if (hit) return hit;
  const ids = new Set(applyFilters(s.data.runs, ctx).map((r) => (r as Run).id));
  const list = s.data.conflicts.filter((c) => c.runIds.some((id) => ids.has(id)));
  if (cache.size > 16) cache.clear();
  cache.set(key, list);
  return list;
}

/** True when the loaded data covers every one of dates. */
export const covers = (d: DataState, dates: string[]): boolean =>
  d.loaded !== null && dates.every((x) => x >= d.loaded!.first && x <= d.loaded!.last);

const blockCache = new WeakMap<DataState, Map<string, Block[]>>();
/** The blocks of the given dates (memoised on the data object, dates, clock and filters); [] until those dates are
 *  loaded. B06: the sidebar filters apply to the merged items before layout, in every view. */
export function blocksOf(s: ShellState, dates: string[], opts: { layout?: boolean } = {}): Block[] {
  if (!covers(s.data, dates)) return [];
  const ctx = filterContext(s);
  const key = `${dates.join(",")}|${s.now}|${opts.layout !== false}|${filterKey(ctx)}`;
  let cache = blockCache.get(s.data);
  if (!cache) blockCache.set(s.data, (cache = new Map()));
  const hit = cache.get(key);
  if (hit) return hit;
  const items = applyFilters(mergeAll(s.data.occurrences, s.data.runs, s.now), ctx);
  const blocks = buildBlocks(items, s.data.schedules, dates, Date.parse(s.now), { minMinutes: (MIN_BLOCK_PX / HOUR_PX) * 60, layout: opts.layout });
  if (cache.size > 16) cache.clear();
  cache.set(key, blocks);
  return blocks;
}

/** The blocks of the shown week, used by the Week view and the hook alike. */
export const weekBlocks = (s: ShellState): Block[] => blocksOf(s, weekDates(s.week));

/** B05: the Day view's blocks: the day's own blocks plus the continuation of blocks crossing in from earlier days. */
export const dayBlocks = (s: ShellState): Block[] => blocksOf(s, [s.date]);

/** B05 + B07: the blocks of the current view (Day, Week or Month), so the run detail panel finds the selected run in any view. */
export const viewBlocks = (s: ShellState): Block[] =>
  s.view === "day" ? dayBlocks(s) : s.view === "month" ? blocksOf(s, monthGrid(s.date), { layout: false }) : weekBlocks(s);

/** B05: switching view keeps one anchor: Day/Month from Week take `now`'s date when in the shown week (A), else its Monday. */
export function viewPatch(s: ShellState, view: View): Partial<ShellState> {
  if (view === s.view) return {};
  if (view === "week") return { view, week: mondayOf(s.date) };
  if (s.view === "week") {
    const today = localOf(Date.parse(s.now)).date;
    const date = mondayOf(today) === s.week ? today : s.week;
    return { view, date, week: mondayOf(date) };
  }
  return { view, week: mondayOf(s.date) };
}

export interface Store {
  get(): ShellState;
  set(patch: Partial<ShellState>): void;
  subscribe(fn: () => void): () => void;
}

export function createStore(initial: ShellState): Store {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      subs.forEach((fn) => fn());
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

export interface BurstHookState {
  version: 1;
  app: "Burst";
  accent: string;
  theme: ThemeLook;
  view: View;
  lanes: Lanes;
  scope: Scope;
  columns: { left: ColumnState; right: ColumnState };
  week: { start: string };
  date: string;
  blocks: Record<string, number>;
  selectedRunId: string | null;
  /** B08: "connected" | "reconnecting", null before the live channel starts. */
  live: "connected" | "reconnecting" | null;
  thisDeviceId: string;
  filters: Filters;
}

/** A fresh plain object each call, so changing it changes nothing in the app. */
export function snapshot(s: ShellState): BurstHookState {
  return {
    version: 1,
    app: "Burst",
    accent: ACCENT,
    theme: s.theme,
    view: s.view,
    lanes: s.lanes,
    scope: s.scope,
    columns: { left: s.columns.left, right: s.columns.right },
    week: { start: s.week },
    date: s.date,
    blocks: countByStatus(viewBlocks(s)),
    selectedRunId: s.selectedRunId,
    live: s.live,
    thisDeviceId: thisDevice(s),
    filters: {
      hiddenAgents: [...s.filters.hiddenAgents],
      solo: s.filters.solo,
      hiddenKinds: [...s.filters.hiddenKinds],
      hiddenDevices: [...s.filters.hiddenDevices],
      hiddenStatuses: [...s.filters.hiddenStatuses],
    },
  };
}

/** Install window.__burst (read only: a frozen object whose one member is state()). */
export function installHook(store: Store, w: Window = window): void {
  Object.defineProperty(w, "__burst", { value: Object.freeze({ state: () => snapshot(store.get()) }), configurable: true });
}
