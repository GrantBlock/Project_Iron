// SPDX-License-Identifier: AGPL-3.0-only
// The "Calendars" section of the left sidebar (B10): one toggle per CalDAV calendar; off hides its events layer.
import "./events.css";
import { eventsStore, useEvents, type EventsStore } from "./store";

export function CalendarToggles({ store = eventsStore }: { store?: EventsStore }) {
  const st = useEvents(store);
  return (
    <>
      <div className="label">Calendars</div>
      <div className="cal-list" role="group" aria-label="Calendars">
        {st.calendars.map((c) => {
          const on = !st.hidden.has(c.id);
          return (
            <button key={c.id} type="button" className="cal-toggle" data-testid="calendar-toggle" data-calendar-id={c.id} aria-pressed={on} onClick={() => store.toggle(c.id)}>
              <span className="cal-dot" aria-hidden="true" />
              {c.name}
            </button>
          );
        })}
      </div>
      {st.status === "error" && (
        <div className="cal-status" data-testid="calendar-status" role="status">
          Calendar unavailable
        </div>
      )}
    </>
  );
}
