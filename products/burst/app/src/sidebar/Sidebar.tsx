// SPDX-License-Identifier: AGPL-3.0-only
// The left sidebar (B06, SPEC "Left sidebar"): mini month; Local | Shared (O9: Shared = all runs, Local = runs on this
// device); a lanes toggle; filters, each with a checkbox (checked = shown) and, for agents, a solo click: agents grouped
// by kind (Iron, Claude Code, Netting, Frag), devices, status, and the Conflicts entry (its count and list are B09's).
// Every change goes to the store, so the planner redraws with no reload.
import type { ReactNode } from "react";
import { RunStatusSchema } from "../model";
import { clockLabel, localOf, mondayOf } from "../data/time";
import { shownConflicts, thisDevice, type Lanes, type Scope, type ShellState, type Store } from "../shell/store";
import { KINDS, setHidden, type Filters } from "./filters";
import { MiniMonth } from "./MiniMonth";
import { RULE_WORD } from "../views/columns";
import { CalendarToggles } from "../events/CalendarToggles";

const STATUSES = RunStatusSchema.options;
const STATUS_WORD: Record<string, string> = {
  planned: "Planned", queued: "Queued", running: "Running", succeeded: "Succeeded", failed: "Failed",
  cancelled: "Cancelled", skipped: "Skipped", missed: "Missed", parked: "Parked",
};

function Group(props: { title: string; children: ReactNode }) {
  return (
    <details className="sb-group" open>
      <summary className="label">{props.title}</summary>
      <div className="sb-list">{props.children}</div>
    </details>
  );
}

function Check(props: { testId: string; attrs: Record<string, string>; label: string; checked: boolean; onChange: (checked: boolean) => void; swatch?: string; extra?: ReactNode; indeterminate?: boolean }) {
  // B13: `indeterminate` is a DOM property only (no attribute), so it is set on every render through the ref.
  const mixed = !!props.indeterminate;
  return (
    <div className="sb-row">
      <label className="sb-check">
        <input type="checkbox" ref={(el) => { if (el) el.indeterminate = mixed; }} aria-checked={mixed ? "mixed" : undefined} data-testid={props.testId} {...props.attrs} checked={props.checked} onChange={(e) => props.onChange(e.currentTarget.checked)} />
        {props.swatch ? <span className="sb-swatch" style={{ ["--agent" as string]: props.swatch }} aria-hidden="true" /> : null}
        <span className="sb-name">{props.label}</span>
      </label>
      {props.extra}
    </div>
  );
}

export function Sidebar({ s, store }: { s: ShellState; store: Store }) {
  const conflicts = shownConflicts(s); // review r2 nit 1: follows the filters and scope
  const f = s.filters;
  const setFilters = (p: Partial<Filters>) => store.set({ filters: { ...store.get().filters, ...p } });
  const mine = thisDevice(s);
  const today = localOf(Date.parse(s.now)).date;
  const scopes: { id: Scope; label: string }[] = [
    { id: "local", label: "Local" },
    { id: "shared", label: "Shared" },
  ];
  const nextLanes: Lanes = s.lanes === "off" ? "agent" : "off";
  const filtered = !!(f.solo || f.hiddenAgents.length || f.hiddenKinds.length || f.hiddenDevices.length || f.hiddenStatuses.length);

  return (
    <div className="sidebar">
      <MiniMonth week={s.week} today={today} onPick={(d) => store.set({ week: mondayOf(d), date: d })} />

      <div className="sb-section">
        <div className="seg" role="group" aria-label="Where">
          {scopes.map((it) => (
            <button key={it.id} type="button" className="seg-btn" aria-pressed={s.scope === it.id} data-testid={`scope-${it.id}`} onClick={() => store.set({ scope: it.id })}>
              {it.label}
            </button>
          ))}
        </div>
        <button type="button" className="ctl sb-lanes" data-testid="lanes-toggle" aria-pressed={s.lanes !== "off"} onClick={() => store.set({ lanes: nextLanes })}>
          Lanes {s.lanes === "off" ? "off" : s.lanes === "agent" ? "by agent" : "by device"}
        </button>
      </div>
      <p className="sb-note">{s.scope === "local" ? `Runs on this device${mine ? ` (${s.data.devices.find((d) => d.id === mine)?.name ?? mine})` : ""}` : "All runs"}</p>

      {filtered ? (
        <button type="button" className="ctl sb-clear" onClick={() => setFilters({ hiddenAgents: [], solo: null, hiddenKinds: [], hiddenDevices: [], hiddenStatuses: [] })}>
          Show all
        </button>
      ) : null}

      <Group title="Agents">
        {KINDS.map((k) => {
          const agents = s.data.agents.filter((a) => a.kind === k.id);
          if (!agents.length) return null;
          const hidden = agents.filter((a) => f.hiddenAgents.includes(a.id)).length;
          const kindShown = !f.hiddenKinds.includes(k.id);
          return (
            <div key={k.id} className="sb-kind" data-kind-group={k.id}>
              <Check testId="filter-kind" attrs={{ "data-kind": k.id }} label={k.label} checked={kindShown} indeterminate={kindShown && hidden > 0 && hidden < agents.length} onChange={(c) => setFilters({ hiddenKinds: setHidden(store.get().filters.hiddenKinds, k.id, !c) })} />
              <div className="sb-agents">
                {agents.map((a) => (
                  <Check
                    key={a.id}
                    testId="filter-agent"
                    attrs={{ "data-agent-id": a.id }}
                    label={a.name}
                    swatch={a.colour}
                    checked={!f.hiddenAgents.includes(a.id)}
                    onChange={(c) => setFilters({ hiddenAgents: setHidden(store.get().filters.hiddenAgents, a.id, !c) })}
                    extra={
                      <button
                        type="button"
                        className="sb-solo"
                        data-testid="filter-agent-solo"
                        data-agent-id={a.id}
                        aria-pressed={f.solo === a.id}
                        aria-label={f.solo === a.id ? `Show all agents` : `Show only ${a.name}`}
                        title={f.solo === a.id ? "Show all agents" : `Only ${a.name}`}
                        onClick={() => setFilters({ solo: store.get().filters.solo === a.id ? null : a.id })}
                      >
                        Solo
                      </button>
                    }
                  />
                ))}
              </div>
            </div>
          );
        })}
      </Group>

      <Group title="Devices">
        {s.data.devices.map((d) => (
          <Check key={d.id} testId="filter-device" attrs={{ "data-device-id": d.id }} label={d.id === mine ? `${d.name} (this device)` : d.name} checked={!f.hiddenDevices.includes(d.id)} onChange={(c) => setFilters({ hiddenDevices: setHidden(store.get().filters.hiddenDevices, d.id, !c) })} />
        ))}
      </Group>

      <Group title="Status">
        {STATUSES.map((st) => (
          <Check key={st} testId="filter-status" attrs={{ "data-status": st }} label={STATUS_WORD[st] ?? st} checked={!f.hiddenStatuses.includes(st)} onChange={(c) => setFilters({ hiddenStatuses: setHidden(store.get().filters.hiddenStatuses, st, !c) })} />
        ))}
      </Group>

      <Group title="Calendars">
        <CalendarToggles />
      </Group>

      <div className="sb-conflicts" data-testid="filter-conflicts">
        <span className="label">Conflicts</span>
        <span className="sb-count" data-testid="conflicts-count">{s.data.status === "ready" ? conflicts.length : "–"}</span>
      </div>
      {/* B09: the conflicts of the visible dates; a click selects the conflict's first run (detail panel lists them). */}
      <ul className="sb-conflict-list" data-testid="conflicts-list" aria-label="Conflicts">
        {conflicts.map((c) => {
          const at = localOf(Date.parse(c.window.start));
          const names = c.runIds.map((id) => {
            const r = s.data.runs.find((x) => x.id === id);
            return s.data.agents.find((a) => a.id === r?.agentId)?.name ?? r?.agentId ?? id;
          });
          return (
            <li key={c.id}>
              <button type="button" className="sb-conflict" data-testid="conflict-item" data-rule={c.rule} data-severity={c.severity} data-conflict-id={c.id}
                aria-pressed={!!s.selectedRunId && c.runIds.includes(s.selectedRunId)}
                onClick={() => store.set({ selectedRunId: c.runIds[0] ?? null })}>
                <span className="sb-conflict-rule">{RULE_WORD[c.rule] ?? c.rule}</span>
                <span className="sb-conflict-when">{at.date.slice(5)} {clockLabel(at.minute)} · {names.join(", ")}</span>
              </button>
            </li>
          );
        })}
        {s.data.status === "ready" && !conflicts.length ? <li className="sb-note">No conflicts in this range.</li> : null}
      </ul>
    </div>
  );
}
