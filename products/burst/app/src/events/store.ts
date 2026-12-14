// SPDX-License-Identifier: AGPL-3.0-only
// The personal events layer's own small store (B10): the calendars, their parsed events (one REPORT each at start)
// and which calendars are hidden. Kept apart from the shell store, so events never touch blocks or their counts.
import { useSyncExternalStore } from "react";
import type { DataConfig } from "../data/client";
import { DEFAULT_CALENDARS, fetchCalendar, type CalEvent, type CalendarRef } from "../data/caldav";

export interface EventsState {
  calendars: CalendarRef[];
  events: CalEvent[];
  hidden: ReadonlySet<string>;
  status: "idle" | "loading" | "ready" | "error";
}

export interface EventsStore {
  get(): EventsState;
  subscribe(fn: () => void): () => void;
  toggle(calendarId: string): void;
  load(config: DataConfig | null, fetchFn?: typeof fetch): Promise<void>;
}

export function createEventsStore(calendars: CalendarRef[] = DEFAULT_CALENDARS): EventsStore {
  let s: EventsState = { calendars, events: [], hidden: new Set(), status: "idle" };
  const subs = new Set<() => void>();
  const set = (p: Partial<EventsState>) => {
    s = { ...s, ...p };
    for (const f of subs) f();
  };
  return {
    get: () => s,
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    toggle(id) {
      const hidden = new Set(s.hidden);
      if (hidden.has(id)) hidden.delete(id);
      else hidden.add(id);
      set({ hidden });
    },
    async load(config, fetchFn) {
      if (!config) return set({ status: "error" });
      set({ status: "loading" });
      const results = await Promise.allSettled(s.calendars.map((c) => fetchCalendar(config, c, fetchFn)));
      const events = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
      set({ events, status: results.some((r) => r.status === "rejected") ? "error" : "ready" });
    },
  };
}

/** The app's one events store (main.tsx loads it once the Netting config is known). */
export const eventsStore = createEventsStore();

export const useEvents = (store: EventsStore = eventsStore): EventsState => useSyncExternalStore(store.subscribe, store.get, store.get);
