// SPDX-License-Identifier: AGPL-3.0-only
// The personal events of one Week day column (B10): `data-testid="event"`, never a block (no button, no run id).
// Timed events sit at their Central rows; all-day events are a strip at the top of the column.
import { useMemo } from "react";
import "./events.css";
import { expandEvents, type EventInstance } from "../data/caldav";
import { clockLabel, weekDates } from "../data/time";
import { HOUR_PX, MIN_BLOCK_PX } from "../shell/store";
import { eventsStore, useEvents, type EventsStore } from "./store";

const ALL_DAY_PX = 16;

/** The visible instances of the week starting at monday, by viewer date. */
export function useWeekEvents(monday: string, store: EventsStore = eventsStore): Map<string, EventInstance[]> {
  const st = useEvents(store);
  return useMemo(() => {
    const shown = st.events.filter((e) => !st.hidden.has(e.calendarId));
    const by = new Map<string, EventInstance[]>();
    for (const i of expandEvents(shown, weekDates(monday))) by.set(i.date, [...(by.get(i.date) ?? []), i]);
    return by;
  }, [st.events, st.hidden, monday]);
}

export function DayEvents({ items }: { items: EventInstance[] | undefined }) {
  if (!items?.length) return null;
  const allDay = items.filter((i) => i.allDay);
  return (
    <>
      {allDay.map((i, k) => (
        <div key={i.id} className="event all-day" data-testid="event" data-event-id={i.id} data-date={i.date} data-all-day="true" data-calendar-id={i.calendarId} title={`${i.title}, all day`} style={{ top: k * ALL_DAY_PX, height: ALL_DAY_PX - 1 }}>
          <span className="event-text">{i.title}</span>
        </div>
      ))}
      {items
        .filter((i) => !i.allDay)
        .map((i) => {
          const height = Math.max(MIN_BLOCK_PX, (i.minutes / 60) * HOUR_PX);
          return (
            <div key={i.id} className="event" data-testid="event" data-event-id={i.id} data-date={i.date} data-all-day="false" data-calendar-id={i.calendarId} title={`${i.title}, ${clockLabel(i.minute)}`} style={{ top: (i.minute / 60) * HOUR_PX, height }}>
              <span className="event-text">{i.title}</span>
            </div>
          );
        })}
    </>
  );
}
