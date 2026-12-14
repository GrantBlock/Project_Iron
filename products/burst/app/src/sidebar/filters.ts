// SPDX-License-Identifier: AGPL-3.0-only
// Left-sidebar filters (B06): which blocks the planner shows. A block is shown when its agent, the agent's kind, its
// device and its status are all not hidden, and, with a solo agent, its agent is the solo one. Scope (O9): Shared
// shows everything; Local shows only runs on this device (`thisDeviceId`); predicted occurrences with no run are not
// runs yet, so Local leaves them out (A). Pure functions, used by the store (src/shell/store.ts) for every view.
import { z } from "zod";
import type { Agent, Item } from "../model";

export const FiltersSchema = z.object({
  hiddenAgents: z.array(z.string()).max(500),
  solo: z.string().nullable(),
  hiddenKinds: z.array(z.string()).max(50),
  hiddenDevices: z.array(z.string()).max(500),
  hiddenStatuses: z.array(z.string()).max(50),
});
export type Filters = z.infer<typeof FiltersSchema>;

export const defaultFilters = (): Filters => ({ hiddenAgents: [], solo: null, hiddenKinds: [], hiddenDevices: [], hiddenStatuses: [] });

/** The kinds in sidebar order, with their group labels (SPEC "Left sidebar"). */
export const KINDS: { id: Agent["kind"]; label: string }[] = [
  { id: "iron", label: "Iron" },
  { id: "claude-code", label: "Claude Code" },
  { id: "netting-job", label: "Netting" },
  { id: "frag", label: "Frag" },
];

const isRun = (i: Item): boolean => "id" in i;

export interface FilterContext {
  filters: Filters;
  scope: "local" | "shared";
  thisDeviceId: string;
  agents: Agent[];
}

/** A stable key of everything that changes the result (for memoising). */
export const filterKey = (c: FilterContext): string =>
  JSON.stringify([c.filters, c.scope, c.scope === "local" ? c.thisDeviceId : "", c.filters.hiddenKinds.length ? c.agents.map((a) => a.id) : []]);

/** True when nothing is filtered out. */
export const isUnfiltered = (c: FilterContext): boolean =>
  c.scope === "shared" && !c.filters.solo && !c.filters.hiddenAgents.length && !c.filters.hiddenKinds.length && !c.filters.hiddenDevices.length && !c.filters.hiddenStatuses.length;

/** The items (runs and predicted occurrences) the filters let through. */
export function applyFilters(items: Item[], c: FilterContext): Item[] {
  if (isUnfiltered(c)) return items;
  const f = c.filters;
  const kindOf = new Map(c.agents.map((a) => [a.id, a.kind as string]));
  const agents = new Set(f.hiddenAgents);
  const kinds = new Set(f.hiddenKinds);
  const devices = new Set(f.hiddenDevices);
  const statuses = new Set(f.hiddenStatuses);
  return items.filter((i) => {
    if (c.scope === "local" && (!isRun(i) || i.deviceId !== c.thisDeviceId)) return false;
    if (f.solo && i.agentId !== f.solo) return false;
    if (agents.has(i.agentId) || devices.has(i.deviceId) || statuses.has(i.status)) return false;
    const k = kindOf.get(i.agentId);
    return !(k && kinds.has(k));
  });
}

/** Add or remove one value of a hidden list. */
export function setHidden(list: string[], value: string, hidden: boolean): string[] {
  const rest = list.filter((v) => v !== value);
  return hidden ? [...rest, value] : rest;
}

/** r1 should-fix: drop saved solo / hidden agent and device ids that the loaded lists do not hold (renamed or removed). */
export function pruneFilters(f: Filters, agentIds: string[], deviceIds: string[]): Filters {
  const a = new Set(agentIds);
  const d = new Set(deviceIds);
  const hiddenAgents = f.hiddenAgents.filter((x) => a.has(x));
  const hiddenDevices = f.hiddenDevices.filter((x) => d.has(x));
  const solo = f.solo !== null && a.has(f.solo) ? f.solo : null;
  if (solo === f.solo && hiddenAgents.length === f.hiddenAgents.length && hiddenDevices.length === f.hiddenDevices.length) return f;
  return { ...f, solo, hiddenAgents, hiddenDevices };
}
