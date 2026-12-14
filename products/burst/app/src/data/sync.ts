// SPDX-License-Identifier: AGPL-3.0-only
// Keeps the store's data in step with the shown week (B04): devices, agents and schedules once, then runs and
// occurrences for the week's local window [Mon 00:00, next Mon 00:00) Central whenever `week` changes. A newer week
// wins over a slower older answer. B05: the window is the view's range (`rangeOf`: the week, or the month grid). `upsertRun` is the entry point for live updates (B08).
import type { Run } from "../model";
import { rangeOf, visibleOf, type Store } from "../shell/store";
import type { Client } from "./client";
import { windowOf } from "./time";
import { pruneFilters } from "../sidebar/filters";

export interface Sync {
  /** Load (or reload) the shown week now. */
  reload(): Promise<void>;
  stop(): void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function startSync(store: Store, client: Client | null): Sync {
  let seq = 0;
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
      const [, runs, occurrences, conflicts] = await Promise.all([loadBase(), client.runs(w), client.occurrences(w), client.conflicts(windowOf(vis.first, vis.last))]);
      if (mine !== seq) return;
      patchData({ status: "ready", loaded: range, runs, occurrences, conflicts });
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
  return { reload, stop: unsub };
}

/** Replace (or add) one run in the loaded data, e.g. from a live message (B08). */
export function upsertRun(store: Store, run: Run): void {
  const d = store.get().data;
  const i = d.runs.findIndex((r) => r.id === run.id);
  const runs = i < 0 ? [...d.runs, run] : d.runs.map((r, k) => (k === i ? run : r));
  store.set({ data: { ...d, runs } });
}
