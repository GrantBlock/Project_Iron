// H7 S4: the mobile ports list, kept live while the phone is paired (on every tab, not only Ports).
// - Read from GET /ports?mobile=true (H2 cache: offline it is the cached list) and GET /nodes for computer names.
// - Live from the event stream: port.added (only showOnPhones), port.status, port.removed. Every time the stream
//   (re)opens the list is fetched again, and events that arrived during that fetch are applied again on top, so
//   nothing that happened in the gap is lost. Each change is written back to the cache (without an ETag, so the
//   next fetch is a full one).
// - Hoard never creates ports (Shatter does): there is no POST /ports anywhere in the app.
import type { MobilePort, NodeStatus, SseEvent } from "@hoard/netting-api";
import type { Client } from "@hoard/netting-client";

export type PortsState = {
  ports: MobilePort[];
  /** nodeId -> computer name, from GET /nodes. */
  nodeNames: Record<string, string>;
  /** true once a list (fresh or cached) has been read. */
  loaded: boolean;
};

const EMPTY: PortsState = { ports: [], nodeNames: {}, loaded: false };
let state: PortsState = EMPTY;
const listeners = new Set<() => void>();

function set(next: PortsState) {
  state = next;
  for (const fn of [...listeners]) fn();
}

export const portsStore = {
  get: () => state,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

type PortEvent = Extract<SseEvent, { type: "port.added" | "port.status" | "port.removed" }>;
const isPortEvent = (e: SseEvent): e is PortEvent => e.type === "port.added" || e.type === "port.status" || e.type === "port.removed";

/** The list after one event (pure; applying the same event twice changes nothing more). */
export function applyPortEvent(ports: MobilePort[], e: PortEvent): MobilePort[] {
  if (e.type === "port.added") {
    if (!e.data.showOnPhones) return ports.filter((p) => p.id !== e.data.id);
    const i = ports.findIndex((p) => p.id === e.data.id);
    return i < 0 ? [...ports, e.data] : ports.map((p, j) => (j === i ? e.data : p));
  }
  if (e.type === "port.status") {
    return ports.map((p) => (p.id === e.data.id ? { ...p, status: e.data.status, lastChecked: e.data.lastChecked } : p));
  }
  return ports.filter((p) => p.id !== e.data.id);
}

export type PortGroup = { project: string; ports: MobilePort[] };

/** Grouped by project, groups sorted by project name (TEST-CONTRACT H7, decided); rows keep their order. */
export function groupPorts(ports: MobilePort[]): PortGroup[] {
  const by = new Map<string, MobilePort[]>();
  for (const p of ports) {
    if (!p.showOnPhones) continue;
    const list = by.get(p.project);
    if (list) list.push(p);
    else by.set(p.project, [p]);
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([project, list]) => ({ project, ports: list }));
}

const namesOf = (nodes: NodeStatus[]) => Object.fromEntries(nodes.map((n) => [n.id, n.name]));

/** Start keeping the list for this client; returns stop. The list is emptied when stopped (unpaired, new client). */
export function startPorts(client: Client): () => void {
  let stopped = false;
  let gen = 0;
  /** Events seen while a fetch is running, applied again on top of its answer. */
  let during: PortEvent[] | null = null;

  const save = (ports: MobilePort[]) => void client.cache.putJson("ports", { items: ports, nextCursor: null }).catch(() => undefined);

  const loadNodes = async () => {
    try {
      const n = await client.nodes();
      if (!stopped) set({ ...state, nodeNames: { ...state.nodeNames, ...namesOf(n.data.items) } });
    } catch {
      // names fall back to the node id
    }
  };

  const refresh = async () => {
    const mine = ++gen;
    during = [];
    try {
      const page = await client.ports();
      if (stopped || mine !== gen) return;
      let ports = page.data.items.filter((p) => p.showOnPhones);
      for (const e of during ?? []) ports = applyPortEvent(ports, e);
      set({ ...state, ports, loaded: true });
    } catch {
      if (!stopped && mine === gen) set({ ...state, loaded: true });
    } finally {
      if (mine === gen) during = null;
    }
  };

  const onEvent = (e: SseEvent) => {
    if (stopped || !isPortEvent(e)) return;
    during?.push(e);
    const ports = applyPortEvent(state.ports, e);
    set({ ...state, ports });
    save(ports);
    if (e.type === "port.added" && !(e.data.nodeId in state.nodeNames)) void loadNodes();
  };

  const off = client.events.subscribe(onEvent, {
    onState: (s) => {
      if (s === "open" && !stopped) void refresh();
    },
  });
  void refresh();
  void loadNodes();

  return () => {
    stopped = true;
    off();
    set(EMPTY);
  };
}
