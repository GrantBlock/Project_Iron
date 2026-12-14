// SPDX-License-Identifier: AGPL-3.0-only
// The shell's state (B01): one small external store read by the React frame (useSyncExternalStore) and by the
// read-only test hook window.__burst.state() (reference/HOOK.md). No persistence in B01 (settings are B06).
// B04 adds the shown week, the clock (pinned by ?now=), the selected run and the loaded data (src/data/).
import type { Agent, Device, Occurrence, Run, Schedule } from "../model";
import { buildBlocks, countByStatus, mergeAll, type Block } from "../data/blocks";
import { localOf, mondayOf, weekDates } from "../data/time";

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
  /** The app clock (ISO); pinned by `?now=`, else ticking. */
  now: string;
  nowPinned: boolean;
  selectedRunId: string | null;
  data: DataState;
  /** B08: the live channel; null until it starts (no Netting, or before the first load). */
  live: "connected" | "reconnecting" | null;
}

export type LoadStatus = "idle" | "loading" | "ready" | "error";

/** What the data layer has loaded. `runs` and `occurrences` are for `window` (a week's local dates). */
export interface DataState {
  status: LoadStatus;
  error: string | null;
  devices: Device[];
  agents: Agent[];
  schedules: Schedule[];
  /** The week the runs/occurrences below belong to (null before the first load). */
  loadedWeek: string | null;
  runs: Run[];
  occurrences: Occurrence[];
}

export const emptyData = (): DataState => ({ status: "idle", error: null, devices: [], agents: [], schedules: [], loadedWeek: null, runs: [], occurrences: [] });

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
  now,
  nowPinned,
  selectedRunId: null,
  data: emptyData(),
  live: null,
});

/** Rows of 60 minutes each are this many px tall (15-minute lines inside); the minimum block height is 8 px. */
export const HOUR_PX = 48;
export const MIN_BLOCK_PX = 8;

const blockCache = new WeakMap<DataState, { key: string; blocks: Block[] }>();
/** The blocks of the shown week (memoised on the data object, week and clock), used by the view and the hook alike. */
export function weekBlocks(s: ShellState): Block[] {
  if (s.data.loadedWeek !== s.week) return [];
  const key = `${s.week}|${s.now}`;
  const hit = blockCache.get(s.data);
  if (hit && hit.key === key) return hit.blocks;
  const items = mergeAll(s.data.occurrences, s.data.runs, s.now);
  const blocks = buildBlocks(items, s.data.schedules, weekDates(s.week), Date.parse(s.now), { minMinutes: (MIN_BLOCK_PX / HOUR_PX) * 60 });
  blockCache.set(s.data, { key, blocks });
  return blocks;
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
  blocks: Record<string, number>;
  selectedRunId: string | null;
  /** B08: "connected" | "reconnecting", null before the live channel starts. */
  live: "connected" | "reconnecting" | null;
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
    blocks: countByStatus(weekBlocks(s)),
    selectedRunId: s.selectedRunId,
    live: s.live,
  };
}

/** Install window.__burst (read only: a frozen object whose one member is state()). */
export function installHook(store: Store, w: Window = window): void {
  Object.defineProperty(w, "__burst", { value: Object.freeze({ state: () => snapshot(store.get()) }), configurable: true });
}
