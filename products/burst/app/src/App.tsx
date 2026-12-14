// SPDX-License-Identifier: AGPL-3.0-only
// The Burst window frame (B01), after products/netting/desktop/apps/burst/Main.dc.html: the header / tab bar (mark,
// name, Today, previous / next, Day | Week | Month, Lanes Off | Agent | Device), the left sidebar (Local | Shared), the
// planner canvas and the right sidebar (Run detail). B04: Today ‹ › move the week, the canvas shows the Week view.
import { useSyncExternalStore } from "react";
import { BurstMark } from "./ds";
import type { ColumnState, Lanes, Scope, Store, View } from "./shell/store";
import { addDays, localOf, mondayOf, weekLabel } from "./data/time";
import { WeekView } from "./views/WeekView";
import { RunDetail } from "./views/RunDetail";
import type { Client } from "./data/client";

const VIEWS: { id: View; label: string }[] = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
];
const LANES: { id: Lanes; label: string }[] = [
  { id: "off", label: "Off" },
  { id: "agent", label: "Agent" },
  { id: "device", label: "Device" },
];
const SCOPES: { id: Scope; label: string }[] = [
  { id: "local", label: "Local" },
  { id: "shared", label: "Shared" },
];

const toggle = (c: ColumnState): ColumnState => (c === "expanded" ? "collapsed" : "expanded");

function Switch<T extends string>(props: { label: string; items: { id: T; label: string }[]; value: T; onChange: (v: T) => void; testPrefix?: string }) {
  return (
    <div className="seg" role="group" aria-label={props.label}>
      {props.items.map((it) => (
        <button
          key={it.id}
          type="button"
          className="seg-btn"
          aria-pressed={props.value === it.id}
          data-testid={props.testPrefix ? `${props.testPrefix}-${it.id}` : undefined}
          onClick={() => props.onChange(it.id)}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** The data client, filled in once the Netting origin is known (B07 run detail calls it). */
export type ClientRef = { current: Client | null };

// One stable empty ref (a new object per render would re-run the run detail's log effect on every render).
const NO_CLIENT: ClientRef = { current: null };

export function App({ store, client = NO_CLIENT }: { store: Store; client?: ClientRef }) {
  const s = useSyncExternalStore(store.subscribe, store.get);
  const { left, right } = s.columns;
  return (
    <div className="app">
      <header className="top" aria-label="Burst">
        <div className="brand">
          <BurstMark />
          <span>Burst</span>
        </div>
        <div className="nav">
          <button type="button" className="ctl" data-testid="today" onClick={() => store.set({ week: mondayOf(localOf(Date.parse(store.get().now)).date) })}>Today</button>
          <button type="button" className="ctl icon" data-testid="prev" aria-label="Previous week" onClick={() => store.set({ week: addDays(store.get().week, -7) })}>‹</button>
          <button type="button" className="ctl icon" data-testid="next" aria-label="Next week" onClick={() => store.set({ week: addDays(store.get().week, 7) })}>›</button>
          <span className="range" data-testid="range">{weekLabel(s.week)}</span>
        </div>
        <div className="grow" />
        <Switch label="View" items={VIEWS} value={s.view} onChange={(view) => store.set({ view })} testPrefix="view" />
        <Switch label="Lanes" items={LANES} value={s.lanes} onChange={(lanes) => store.set({ lanes })} testPrefix="lanes" />
      </header>
      <div className="cols">
        <aside className={`col left ${left}`} data-col="left" aria-label="Left sidebar">
          <div className="col-top">
            <button type="button" className="ctl icon" data-testid="collapse-left" aria-expanded={left === "expanded"} aria-label={left === "expanded" ? "Collapse left sidebar" : "Expand left sidebar"} onClick={() => store.set({ columns: { left: toggle(left), right } })}>
              {left === "expanded" ? "«" : "»"}
            </button>
          </div>
          <div className="col-body">
            <div className="label">Where</div>
            <Switch label="Where" items={SCOPES} value={s.scope} onChange={(scope) => store.set({ scope })} testPrefix="scope" />
          </div>
        </aside>
        <main className="col view" data-col="view" aria-label="Planner">
          {s.view === "week" ? <WeekView s={s} store={store} /> : <p className="empty-view">This view is not built yet</p>}
        </main>
        <aside className={`col right ${right}`} data-col="right" aria-label="Right sidebar">
          <div className="col-top">
            <button type="button" className="ctl icon" data-testid="collapse-right" aria-expanded={right === "expanded"} aria-label={right === "expanded" ? "Collapse right sidebar" : "Expand right sidebar"} onClick={() => store.set({ columns: { left, right: toggle(right) } })}>
              {right === "expanded" ? "»" : "«"}
            </button>
          </div>
          <div className="col-body">
            <div className="label">Run detail</div>
            <RunDetail s={s} client={client} />
          </div>
        </aside>
      </div>
    </div>
  );
}
