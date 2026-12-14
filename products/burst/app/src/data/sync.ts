// SPDX-License-Identifier: AGPL-3.0-only
// Keeps the store's data in step with the shown week (B04): devices, agents and schedules once, then runs and
// occurrences for the week's local window [Mon 00:00, next Mon 00:00) Central whenever `week` changes. A newer week
// wins over a slower older answer. B05: the window is the view's range (`rangeOf`: the week, or the month grid).
// `upsertRun` is the entry point for live updates (B08).
// B08 part 2: after the first successful load the live channel starts, with `since` = the server clock of that load
// (`x-netting-now`), so changes between the load and the socket opening are back-filled. Each changed run goes through
// `upsertRun`; the channel's state is `store.live`. Live updates land in `data.runs`, so Day, Week and Month all show them.
import type { Run } from "../model";
import { rangeOf, visibleOf, type Store } from "../shell/store";
import type { Client } from "./client";
import { windowOf } from "./time";
import { connectLive, type LiveClient } from "./live";
import { pruneFilters } from "../sidebar/filters";

export interface Sync {
  /** Load (or reload) the shown week now. */
  reload(): Promise<void>;
  stop(): void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface SyncOptions {
  /** Start the live channel after the first load (default true). */
  live?: boolean;
  connect?: typeof connectLive;
}

/** B13: wait after the last live run update before reloading the conflicts. */
export const CONFLICTS_DEBOUNCE_MS = 500;

export function startSync(store: Store, client: Client | null, opts: SyncOptions = {}): Sync {
  let seq = 0;
  let live: LiveClient | null = null;
  let stopped = false;
  const startLive = (since: string | null) => {
    if (live || stopped || !client || opts.live === false) return;
    live = (opts.connect ?? connectLive)({
      baseUrl: client.config.baseUrl,
      token: client.config.token,
      ...(since ? { since } : {}),
      onRun: (run) => {
        upsertRun(store, run);
        conflictsSoon();
      },
      onStatus: (status) => store.set({ live: status }),
    });
    store.set({ live: live.status() });
  };
  // B13 (ISSUES 22): a live run update can create or end a conflict; reload the visible dates' conflicts, debounced
  // so a burst of events costs one request. A full reload (`seq` moved) or a range change during the request wins.
  let conflictTimer: ReturnType<typeof setTimeout> | null = null;
  const conflictsSoon = () => {
    if (conflictTimer) clearTimeout(conflictTimer);
    conflictTimer = setTimeout(() => {
      conflictTimer = null;
      void refreshConflicts();
    }, CONFLICTS_DEBOUNCE_MS);
  };
  async function refreshConflicts(): Promise<void> {
    if (stopped || !client) return;
    const mine = seq;
    const key = keyOf();
    const vis = visibleOf(store.get());
    try {
      const conflicts = await client.conflicts(windowOf(vis.first, vis.last));
      if (stopped || mine !== seq || key !== keyOf()) return;
      patchData({ conflicts });
    } catch {
      // Keep the last list; the next live update or reload tries again.
    }
  }
  let base: Promise<void> | null = null;
  const patchData = (p: Partial<ReturnType<Store["get"]>["data"]>) => store.set({ data: { ...store.get().data, ...p } });

  const loadBase = () =>
    (base ??= (async () => {
      const [devices, agents, schedules] = await Promise.all([client!.devices(), client!.agents(), client!.schedules()]);
      patchData({ devices, agents, schedules });
      // B06 r1: saved filters may name agents or devices that no longer exist; drop those ids.
      const cur = store.get().filters;
      const pruned = pruneFilters(cur, agents.map((a) => a.id), devices.map((x) => x.id));
      if (pruned !== cur) store.set({ filters: pruned });
    })().catch((e) => {
      base = null;
      throw e;
    }));

  async function reload(): Promise<void> {
    if (!client) {
      patchData({ status: "error", error: "No Netting connection is set up." });
      return;
    }
    const mine = ++seq;
    const range = rangeOf(store.get());
    patchData({ status: "loading", error: null });
    try {
      const w = windowOf(range.first, range.last);
      const vis = visibleOf(store.get());
      // B09: conflicts for the visible dates only, so the list matches GET /api/conflicts of the shown range.
      const [, got, occurrences, conflicts] = await Promise.all([loadBase(), client.runsAt(w), client.occurrences(w), client.conflicts(windowOf(vis.first, vis.last))]);
      if (mine !== seq) return;
      // Same range: merge through `newerRun`, so a list taken before a live event cannot put a run back (review r2).
      const cur = store.get().data;
      const same = cur.loaded !== null && cur.loaded.first === range.first && cur.loaded.last === range.last;
      const runs = same ? mergeRuns(cur.runs, got.runs) : got.runs;
      patchData({ status: "ready", loaded: range, runs, occurrences, conflicts });
      startLive(got.serverNow);
    } catch (e) {
      if (mine !== seq) return;
      patchData({ status: "error", error: message(e) });
    }
  }

  const keyOf = () => {
    const r = rangeOf(store.get());
    const v = visibleOf(store.get());
    return `${r.first}|${r.last}|${v.first}|${v.last}`;
  };
  let lastKey = keyOf();
  const unsub = store.subscribe(() => {
    const k = keyOf();
    if (k !== lastKey) {
      lastKey = k;
      void reload();
    }
  });
  void reload();
  return {
    reload,
    stop() {
      stopped = true;
      if (conflictTimer) clearTimeout(conflictTimer);
      unsub();
      live?.close();
      live = null;
    },
  };
}

// Review r2: a run never goes back to an older state. Rank 0 not started, 1 started, 2 ended; a terminal run is never
// replaced by a non-terminal one. Same rank: the later of endedAt/startedAt wins; a tie or a missing time takes the incoming.
const RANK: Record<Run["status"], number> = {
  planned: 0, queued: 0, missed: 0,
  running: 1, parked: 1,
  succeeded: 2, failed: 2, cancelled: 2, skipped: 2,
};
const timeOf = (r: Run) => Date.parse(r.endedAt ?? r.startedAt ?? "");

/** Which of two versions of the same run to keep. */
export function newerRun(cur: Run, inc: Run): Run {
  const a = RANK[cur.status];
  const b = RANK[inc.status];
  if (a !== b) return b > a ? inc : cur;
  const tc = timeOf(cur);
  const ti = timeOf(inc);
  return !Number.isNaN(tc) && !Number.isNaN(ti) && tc > ti ? cur : inc;
}

/** The fetched list, each run merged with the current one; current runs the list lacks (e.g. created live) are kept. */
export function mergeRuns(current: Run[], fetched: Run[]): Run[] {
  const byId = new Map(current.map((r) => [r.id, r]));
  const ids = new Set(fetched.map((r) => r.id));
  return [...fetched.map((r) => (byId.has(r.id) ? newerRun(byId.get(r.id)!, r) : r)), ...current.filter((r) => !ids.has(r.id))];
}

/** Add one run, or merge it into the loaded data through `newerRun`, e.g. from a live message (B08). */
export function upsertRun(store: Store, run: Run): void {
  const d = store.get().data;
  const i = d.runs.findIndex((r) => r.id === run.id);
  if (i >= 0 && newerRun(d.runs[i]!, run) !== run) return;
  const runs = i < 0 ? [...d.runs, run] : d.runs.map((r, k) => (k === i ? run : r));
  store.set({ data: { ...d, runs } });
}
