// SPDX-License-Identifier: AGPL-3.0-only
// Keeps the store's data in step with the shown week (B04): devices, agents and schedules once, then runs and
// occurrences for the week's local window [Mon 00:00, next Mon 00:00) Central whenever `week` changes. A newer week
// wins over a slower older answer. `upsertRun` is the entry point for live updates (B08).
import type { Run } from "../model";
import type { Store } from "../shell/store";
import type { Client } from "./client";
import { addDays, windowOf } from "./time";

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
    const week = store.get().week;
    patchData({ status: "loading", error: null });
    try {
      const w = windowOf(week, addDays(week, 6));
      const [, runs, occurrences] = await Promise.all([loadBase(), client.runs(w), client.occurrences(w)]);
      if (mine !== seq) return;
      patchData({ status: "ready", loadedWeek: week, runs, occurrences });
    } catch (e) {
      if (mine !== seq) return;
      patchData({ status: "error", error: message(e) });
    }
  }

  let lastWeek = store.get().week;
  const unsub = store.subscribe(() => {
    const w = store.get().week;
    if (w !== lastWeek) {
      lastWeek = w;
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
