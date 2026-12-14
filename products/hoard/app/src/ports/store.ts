// H7 S4: the mobile ports list, kept live while the phone is paired (on every tab, not only Ports).
// - Read from GET /ports?mobile=true (H2 cache: offline it is the cached list) and GET /nodes for computer names.
// - Live from the event stream: port.added (only showOnPhones), port.status, port.removed. Every time the stream
//   (re)opens the list is fetched again, and events that arrived during that fetch are applied again on top, so
//   nothing that happened in the gap is lost. Events that come before the first list wait and are merged into it
//   (as H4 does for nodes); they never stand in for a list.
// - Review r1: the cache is written only from a complete server list (the GET itself, then that list with later
//   events merged in), never from a partial or cached one, and without an ETag so the next fetch is a full one.
// - `fromCache`: Netting did not answer and the list is the saved one; the screen shows its health as unknown.
// - Hoard never creates ports (Shatter does): there is no POST /ports anywhere in the app.
import type { MobilePort, NodeStatus, SseEvent } from "@hoard/netting-api";
import type { Client } from "@hoard/netting-client";

export type PortsState = {
  ports: MobilePort[];
  /** nodeId -> computer name, from GET /nodes. */
  nodeNames: Record<string, string>;
  /** true once a list (fresh or cached) has been read. */
  loaded: boolean;
  /** The list is the cached one (Netting did not answer); `asOf` is when it was fetched. */
  fromCache: boolean;
  asOf: number | null;
};

const EMPTY: PortsState = { ports: [], nodeNames: {}, loaded: false, fromCache: false, asOf: null };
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
  /** Events since the running fetch started (or, before the first list, since then): merged into its answer. */
  let replay: PortEvent[] = [];
  /** The shown list is a complete server list (plus events): only then may it be written to the cache. */
  let fresh = false;
  let inflight = 0;

  const save = (ports: MobilePort[]) => {
    if (fresh) void client.cache.putJson("ports", { items: ports, nextCursor: null }).catch(() => undefined);
  };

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
    replay = [];
    inflight += 1;
    try {
      const page = await client.ports();
      if (stopped || mine !== gen) return;
      let ports = page.data.items.filter((p) => p.showOnPhones);
      for (const e of replay) ports = applyPortEvent(ports, e);
      replay = [];
      fresh = !page.fromCache;
      set({ ...state, ports, loaded: true, fromCache: page.fromCache, asOf: page.asOf });
      save(ports);
    } catch {
      if (!stopped && mine === gen) set({ ...state, loaded: true });
    } finally {
      inflight -= 1;
    }
  };

  const onEvent = (e: SseEvent) => {
    if (stopped || !isPortEvent(e)) return;
    if (!state.loaded || inflight > 0) replay.push(e);
    if (e.type === "port.added" && !(e.data.nodeId in state.nodeNames)) void loadNodes();
    if (!state.loaded) return; // waits for the first list
    const ports = applyPortEvent(state.ports, e);
    set({ ...state, ports });
    save(ports);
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
