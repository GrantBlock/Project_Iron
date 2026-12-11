// T3: the mesh VPN watcher. Polls the Tailscale adapter every 2 s (A) so a dropped route shows within 5 s, and runs
// Connect / Disconnect. Pure TypeScript (no Node or Electron): the main process runs it over adapters/tailscale.ts,
// the browser dev build over its test-only fake (src/shell/vpnFake.ts).
import type { TailscaleReading, VpnNode } from "./adapters/tailscale";

export type { VpnNode } from "./adapters/tailscale";

/** (A) SPEC: poll every 2 s. */
export const POLL_MS = 2000;

export type VpnState = "off" | "connecting" | "connected" | "dropped" | "not-installed";
export interface VpnSnapshot {
  state: VpnState;
  self: VpnNode | null;
  nodes: VpnNode[];
  message?: string;
}

export interface VpnAdapter {
  status(): Promise<TailscaleReading>;
  up(): Promise<void>;
  down(): Promise<void>;
}

export interface VpnWatcher {
  start(): void;
  stop(): void;
  current(): VpnSnapshot;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const copyNode = (n: VpnNode): VpnNode => ({ name: n.name, address: n.address, online: n.online, os: n.os, self: n.self });

function snap(state: VpnState, self: VpnNode | null, nodes: readonly VpnNode[], msg?: string): VpnSnapshot {
  const s: VpnSnapshot = { state, self: self ? copyNode(self) : null, nodes: nodes.map(copyNode) };
  if (msg) s.message = msg;
  return s;
}
const cloneSnap = (s: VpnSnapshot) => snap(s.state, s.self, s.nodes, s.message);

export const OFF: VpnSnapshot = Object.freeze({ state: "off", self: null, nodes: [] }) as VpnSnapshot;

export function createVpnWatcher(deps: { adapter: VpnAdapter; onChange: (s: VpnSnapshot) => void }): VpnWatcher {
  let cur: VpnSnapshot = snap("off", null, []);
  let timer: ReturnType<typeof setInterval> | null = null;
  // Each Connect / Disconnect starts a new generation: a poll that began before it (or answers while it runs) is
  // stale and dropped, so a user stop never reads as "dropped" and a connect never flickers back to "off".
  let gen = 0;
  let busy = false;

  const set = (next: VpnSnapshot) => {
    if (JSON.stringify(next) === JSON.stringify(cur)) return;
    cur = next;
    deps.onChange(cloneSnap(cur));
  };

  /** The route was up (connected or already dropped) and the user did not stop it. */
  const wasUp = () => cur.state === "connected" || cur.state === "dropped";

  const apply = (r: TailscaleReading) => {
    switch (r.state) {
      case "connected":
      case "connecting":
      case "not-installed":
        set(snap(r.state, r.self, r.nodes, r.message));
        return;
      default: {
        const next = wasUp() ? "dropped" : "off";
        // A failed Connect's message stays while the VPN stays off.
        set(snap(next, r.self, r.nodes, r.message ?? (next === "off" && cur.state === "off" ? cur.message : undefined)));
      }
    }
  };

  // One status call at a time: a tick while one is still running (a slow CLI) is skipped, never overlapped.
  let running: Promise<void> | null = null;
  const poll = (): Promise<void> => {
    if (running) return running;
    running = pollOnce().finally(() => {
      running = null;
    });
    return running;
  };
  /** After Connect: wait out a poll that began before it (its answer is stale), then poll at once. */
  const freshPoll = async () => {
    if (running) await running;
    await poll();
  };

  const pollOnce = async () => {
    const g = gen;
    try {
      const r = await deps.adapter.status();
      if (g === gen && !busy) apply(r);
    } catch (e) {
      if (g !== gen || busy) return;
      if (wasUp()) set(snap("dropped", cur.self && { ...cur.self, online: false }, cur.nodes.map((n) => ({ ...n, online: false })), message(e)));
      else set(snap(cur.state === "not-installed" ? "not-installed" : "off", cur.self, cur.nodes, message(e)));
    }
  };

  return {
    start() {
      if (timer) return;
      void poll();
      timer = setInterval(() => void poll(), POLL_MS);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
      gen++;
    },
    current: () => cloneSnap(cur),
    async connect() {
      gen++;
      busy = true;
      set(snap("connecting", cur.self, cur.nodes));
      try {
        await deps.adapter.up();
      } catch (e) {
        busy = false;
        gen++;
        set(snap("off", cur.self, cur.nodes, message(e)));
        return;
      }
      busy = false;
      gen++;
      await freshPoll();
    },
    async disconnect() {
      gen++;
      busy = true;
      try {
        await deps.adapter.down();
      } catch (e) {
        busy = false;
        gen++;
        set({ ...cloneSnap(cur), message: message(e) });
        return;
      }
      busy = false;
      gen++;
      set(snap("off", cur.self && { ...cur.self, online: false }, cur.self ? [{ ...cur.self, online: false }] : []));
    },
  };
}
