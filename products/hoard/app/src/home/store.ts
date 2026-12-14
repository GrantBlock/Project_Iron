// Home's data (H4): the computers (GET /nodes, live through SSE `node.status`) and Recent in Shared
// (GET /jolt/shared?recent=5, A). Both come from the client's cache first (stamped "as of"), then from Netting.
// One store for the app, started while paired, read by React with useSyncExternalStore.
// Rules (TEST-CONTRACT "H4", review r1):
// - The cached copy is drawn at once; `live` turns true only when Netting answered (a fetch or an event).
// - An event that lands before any list is held waits and is merged into the first list (cache or GET); the node
//   cache is only written from an event when a full list is held, so an event never replaces the list.
// - An event that lands while a GET /nodes is on its way wins over that GET's (older) copy of the same computer.
// - A GET that falls back to the cache never replaces a list already shown; it marks it stale (grey, "as of").
// - Every SSE open re-reads /nodes, so a change made before the stream opened is not missed.
// - Recent: only the newest call's answer is used; the list is `recentLive` only when Netting answered.
import { FileEntry, Page, type NodeStatus } from "@hoard/netting-api";
import type { Client, StreamState } from "@hoard/netting-client";
import { getClient } from "../client";

export const RECENT_COUNT = 5;
export const K_NODES = "nodes";
export const K_RECENT = "recent";
export const RECENT_PATH = `/jolt/shared?recent=${RECENT_COUNT}`;

export type HomeData = {
  /** null until the cache or Netting gave a list. */
  nodes: NodeStatus[] | null;
  nodesAsOf: number | null;
  /** true once Netting confirmed the list since it was read from the cache (or since it went stale). */
  live: boolean;
  recent: FileEntry[] | null;
  recentAsOf: number | null;
  /** true when the shown Recent list came from Netting (not the cache). */
  recentLive: boolean;
};

const EMPTY: HomeData = { nodes: null, nodesAsOf: null, live: false, recent: null, recentAsOf: null, recentLive: false };
let data: HomeData = EMPTY;
const listeners = new Set<() => void>();

function set(patch: Partial<HomeData>) {
  data = { ...data, ...patch };
  for (const fn of [...listeners]) fn();
}

export const homeStore = {
  get: () => data,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

/** The newest files first, folders left out, at most RECENT_COUNT. */
export function newestFiles(items: FileEntry[]): FileEntry[] {
  return items
    .filter((f) => f.kind === "file")
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
    .slice(0, RECENT_COUNT);
}

/** Put `node` into `list` (replacing the same id, else appended). */
export function upsertNode(list: NodeStatus[], node: NodeStatus): NodeStatus[] {
  const i = list.findIndex((n) => n.id === node.id);
  if (i < 0) return [...list, node];
  const next = list.slice();
  next[i] = node;
  return next;
}

// ---- running state (one run per paired client) ----

type Run = {
  client: Client;
  stop: () => void;
  /** Event counter; `touched` holds the counter value of each computer's last event. */
  seq: number;
  touched: Map<string, number>;
  /** Events that came before any list was held (merged into the first list). */
  pending: Map<string, NodeStatus>;
  nodesBusy: Promise<void> | null;
  recentSeq: number;
};
let run: Run | null = null;

/** Start loading and listening with `client` (default: the app's client). Returns the stop function. */
export function startHome(client: Client = getClient()): () => void {
  stopHome();
  const r: Run = { client, stop: () => undefined, seq: 0, touched: new Map(), pending: new Map(), nodesBusy: null, recentSeq: 0 };
  run = r;
  const off = client.events.subscribe(
    (e) => {
      if (run !== r || e.type !== "node.status") return;
      r.touched.set(e.data.id, ++r.seq);
      if (data.nodes === null) {
        r.pending.set(e.data.id, e.data);
        return;
      }
      const nodes = upsertNode(data.nodes, e.data);
      set({ nodes, nodesAsOf: Date.now(), live: true });
      void client.cache.putJson(K_NODES, { items: nodes, nextCursor: null }).catch(() => undefined);
    },
    {
      onState: (s: StreamState) => {
        if (s === "open" && run === r) void refreshNodes();
      },
    },
  );
  r.stop = off;
  void readCache(r).then(() => refreshRecent());
  void refreshNodes();
  return stopHome;
}

export function stopHome() {
  if (!run) return;
  const r = run;
  run = null;
  r.stop();
  data = EMPTY;
  for (const fn of [...listeners]) fn();
}

/** The first list: merge the events that waited for it. */
function withPending(r: Run, items: NodeStatus[]): NodeStatus[] {
  let out = items;
  for (const n of r.pending.values()) out = upsertNode(out, n);
  r.pending.clear();
  return out;
}

async function readCache(r: Run) {
  const [nodes, recent] = await Promise.all([
    r.client.cache.getJson<{ items: NodeStatus[] }>(K_NODES).catch(() => undefined),
    r.client.cache.getJson<{ items: FileEntry[] }>(K_RECENT).catch(() => undefined),
  ]);
  if (run !== r) return;
  // Netting may have answered first; the cache only fills what is still empty.
  if (nodes && data.nodes === null) set({ nodes: withPending(r, nodes.data.items), nodesAsOf: nodes.asOf, live: false });
  if (recent && data.recent === null) set({ recent: newestFiles(recent.data.items), recentAsOf: recent.asOf, recentLive: false });
}

/** Re-read GET /nodes (one at a time; a call while one runs waits for it and runs again). */
export function refreshNodes(): Promise<void> {
  const r = run;
  if (!r) return Promise.resolve();
  const go = async () => {
    if (run !== r) return;
    const startSeq = r.seq;
    try {
      const res = await r.client.nodes();
      if (run !== r) return;
      if (res.fromCache) {
        // Netting did not answer: never replace a list already shown; only fill an empty strip.
        if (data.nodes === null) set({ nodes: withPending(r, res.data.items), nodesAsOf: res.asOf, live: false });
        else markStale();
        return;
      }
      // Computers an event changed after this GET started keep the event's copy.
      const mine = new Map((data.nodes ?? []).map((n) => [n.id, n]));
      for (const n of r.pending.values()) mine.set(n.id, n);
      const fresh = (id: string) => (r.touched.get(id) ?? 0) > startSeq && mine.has(id);
      const items = res.data.items.map((n) => (fresh(n.id) ? mine.get(n.id)! : n));
      for (const [id] of r.touched) if (fresh(id) && !items.some((n) => n.id === id)) items.push(mine.get(id)!);
      r.pending.clear();
      set({ nodes: items, nodesAsOf: res.asOf, live: true });
    } catch {
      // Nothing cached and Netting not answering: the strip stays as it is (empty, not an error).
    }
  };
  const prev = r.nodesBusy ?? Promise.resolve();
  const next = prev.then(go, go);
  r.nodesBusy = next;
  return next;
}

/** Re-read Recent in Shared (whenever Home opens). Only the newest call's answer is used. */
export async function refreshRecent(): Promise<void> {
  const r = run;
  if (!r) return;
  const mine = ++r.recentSeq;
  try {
    const page = await r.client.request({ path: RECENT_PATH, schema: Page(FileEntry), retries: 1 });
    if (run !== r || mine !== r.recentSeq) return;
    const entry = await r.client.cache.putJson(K_RECENT, page).catch(() => null);
    if (run !== r || mine !== r.recentSeq) return;
    set({ recent: newestFiles(page.items), recentAsOf: entry?.asOf ?? Date.now(), recentLive: true });
  } catch {
    // Keep what is shown (the cached list, or nothing); it is no longer confirmed.
    if (run === r && mine === r.recentSeq && data.recentLive) set({ recentLive: false });
  }
}

/** Netting stopped answering: what is shown can no longer be confirmed. */
export function markStale() {
  if (data.live || data.recentLive) set({ live: false, recentLive: false });
}
