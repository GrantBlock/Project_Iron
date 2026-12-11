// @vitest-environment node
// T3 acceptance (Lydia, written before the code): the mesh VPN watcher, with a fake adapter and fake timers.
//
// What `src/native/vpnWatcher.ts` must export (pure TypeScript, no Node or Electron imports, so the browser build
// can run it over its test-only fake too; timers are the global setTimeout/setInterval):
//
//   export const POLL_MS = 2000;                                   // (A) SPEC: poll every 2 s
//   export type VpnState = "off" | "connecting" | "connected" | "dropped" | "not-installed";
//   export interface VpnSnapshot { state: VpnState; self: VpnNode | null; nodes: VpnNode[]; message?: string }
//   export function createVpnWatcher(deps: {
//     adapter: { status(): Promise<TailscaleReading>; up(): Promise<void>; down(): Promise<void> };  // adapters/tailscale.ts
//     onChange: (s: VpnSnapshot) => void;                         // called whenever the snapshot changes (deep compare:
//                                                                 // state, self, nodes, message); never for a poll that
//                                                                 // changes nothing
//   }): {
//     start(): void;            // polls status() at once, then every POLL_MS
//     stop(): void;             // no more polls
//     current(): VpnSnapshot;   // before the first answer: state "off", self null, nodes []
//     connect(): Promise<void>; // state "connecting" at once (onChange), then adapter.up(); when up() resolves it polls
//                               // at once (no wait for the next tick). up() rejects → state "off" with its message.
//     disconnect(): Promise<void>; // adapter.down(), then state "off" (a user stop is never "dropped").
//   };
//
// Mapping of each poll: reading "connected" → connected; "connecting" → connecting; "not-installed" → not-installed
// (with the message). Reading "off", or status() rejecting, while the last state was connected or dropped (and the
// user did not disconnect) → "dropped"; otherwise "off". From dropped, a "connected" reading → connected again.
// A drop (Running → Stopped, or exec failure) is reported within 5 s.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TailscaleReading, VpnNode } from "./adapters/tailscale";
import { createVpnWatcher, POLL_MS, type VpnSnapshot } from "./vpnWatcher";

const n = (name: string, address: string, online: boolean, self = false): VpnNode => ({ name, address, online, os: "windows", self });
const NODES = [n("pc-1", "100.64.0.1", true, true), n("pc-2", "100.64.0.2", true), n("pc-3", "100.64.0.3", false)];

function fakeAdapter(initial: "connected" | "off" | "not-installed" | "connecting" = "off") {
  const f = {
    reading: initial as TailscaleReading["state"],
    fail: false,
    upFails: false,
    statusCalls: 0,
    upCalls: 0,
    downCalls: 0,
    adapter: {
      status: async (): Promise<TailscaleReading> => {
        f.statusCalls++;
        if (f.fail) throw new Error("tailscaled not answering");
        if (f.reading === "not-installed")
          return { state: "not-installed", backend: null, self: null, nodes: [], message: "Install Tailscale, then restart Shatter." };
        const backend = { connected: "Running", connecting: "Starting", off: "Stopped" }[f.reading];
        const copy = (x: VpnNode) => ({ ...x });
        return { state: f.reading, backend, self: copy(NODES[0]), nodes: (f.reading === "connected" ? NODES : [NODES[0]]).map(copy) };
      },
      up: async () => {
        f.upCalls++;
        if (f.upFails) throw new Error("Access denied: run as administrator");
        f.reading = "connected";
      },
      down: async () => {
        f.downCalls++;
        f.reading = "off";
      },
    },
  };
  return f;
}

function watch(f: ReturnType<typeof fakeAdapter>) {
  const seen: VpnSnapshot[] = [];
  const w = createVpnWatcher({ adapter: f.adapter, onChange: (s) => seen.push(s) });
  // The run of states the UI went through (consecutive repeats, e.g. a node list update, collapsed).
  const states = () => seen.map((s) => s.state).filter((s, i, a) => i === 0 || a[i - 1] !== s);
  return { w, seen, states };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("vpn watcher", () => {
  it("polls every 2 s, starting at once", async () => {
    expect(POLL_MS).toBe(2000);
    const f = fakeAdapter("off");
    const { w } = watch(f);
    expect(w.current()).toEqual({ state: "off", self: null, nodes: [] });
    w.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.statusCalls).toBe(1);
    await vi.advanceTimersByTimeAsync(1999);
    expect(f.statusCalls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.statusCalls).toBe(2);
    await vi.advanceTimersByTimeAsync(8000);
    expect(f.statusCalls).toBe(6);
    w.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f.statusCalls).toBe(6);
  });

  it("reports connected with the nodes on the first poll; onChange once per change, not per poll", async () => {
    const f = fakeAdapter("connected");
    const { w, seen, states } = watch(f);
    w.start();
    await vi.advanceTimersByTimeAsync(6000);
    expect(states()).toEqual(["connected"]);
    expect(seen[0].nodes.map((x) => x.name)).toEqual(["pc-1", "pc-2", "pc-3"]);
    expect(seen[0].self?.name).toBe("pc-1");
    expect(w.current().state).toBe("connected");
    w.stop();
  });

  it("Connect: off → connecting → connected, polling as soon as up() resolves", async () => {
    const f = fakeAdapter("off");
    const { w, states } = watch(f);
    w.start();
    await vi.advanceTimersByTimeAsync(0);
    const before = f.statusCalls;
    const p = w.connect();
    expect(w.current().state).toBe("connecting");
    await p;
    expect(f.upCalls).toBe(1);
    expect(f.statusCalls).toBe(before + 1);
    expect(w.current().state).toBe("connected");
    expect(states()).toEqual(["off", "connecting", "connected"]);
    w.stop();
  });

  it("a peer going offline while connected is reported (new nodes), still connected", async () => {
    const f = fakeAdapter("connected");
    const { w, seen } = watch(f);
    w.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toHaveLength(1);
    NODES[1].online = false;
    try {
      await vi.advanceTimersByTimeAsync(POLL_MS);
      expect(seen).toHaveLength(2);
      expect(seen[1].state).toBe("connected");
      expect(seen[1].nodes.find((x) => x.name === "pc-2")?.online).toBe(false);
    } finally {
      NODES[1].online = true;
      w.stop();
    }
  });

  it("a failed up() goes back to off with the CLI's message", async () => {
    const f = fakeAdapter("off");
    f.upFails = true;
    const { w } = watch(f);
    w.start();
    await vi.advanceTimersByTimeAsync(0);
    await w.connect().catch(() => undefined);
    expect(w.current().state).toBe("off");
    expect(w.current().message).toMatch(/Access denied/);
    w.stop();
  });

  it("a drop (Running → Stopped) is reported as dropped within 5 s", async () => {
    const f = fakeAdapter("connected");
    const { w, states } = watch(f);
    w.start();
    await vi.advanceTimersByTimeAsync(500);
    expect(w.current().state).toBe("connected");
    f.reading = "off";
    await vi.advanceTimersByTimeAsync(5000);
    expect(w.current().state).toBe("dropped");
    expect(states()).toEqual(["connected", "dropped"]);
    w.stop();
  });

  it("an exec failure while connected is reported as dropped within 5 s, and recovery shows connected", async () => {
    const f = fakeAdapter("connected");
    const { w, states } = watch(f);
    w.start();
    await vi.advanceTimersByTimeAsync(500);
    f.fail = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(w.current().state).toBe("dropped");
    // still down: stays dropped (not off)
    f.fail = false;
    f.reading = "off";
    await vi.advanceTimersByTimeAsync(4000);
    expect(w.current().state).toBe("dropped");
    f.reading = "connected";
    await vi.advanceTimersByTimeAsync(5000);
    expect(w.current().state).toBe("connected");
    expect(states()).toEqual(["connected", "dropped", "connected"]);
    w.stop();
  });

  it("Disconnect runs down() and shows off, never dropped", async () => {
    const f = fakeAdapter("connected");
    const { w, states } = watch(f);
    w.start();
    await vi.advanceTimersByTimeAsync(0);
    await w.disconnect();
    expect(f.downCalls).toBe(1);
    expect(w.current().state).toBe("off");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(w.current().state).toBe("off");
    expect(states()).toEqual(["connected", "off"]);
    w.stop();
  });

  it("Disconnect from dropped shows off", async () => {
    const f = fakeAdapter("connected");
    const { w } = watch(f);
    w.start();
    await vi.advanceTimersByTimeAsync(0);
    f.reading = "off";
    await vi.advanceTimersByTimeAsync(5000);
    expect(w.current().state).toBe("dropped");
    await w.disconnect();
    expect(w.current().state).toBe("off");
    w.stop();
  });

  it("an exec failure while off stays off (nothing was up to drop)", async () => {
    const f = fakeAdapter("off");
    f.fail = true;
    const { w } = watch(f);
    w.start();
    await vi.advanceTimersByTimeAsync(6000);
    expect(w.current().state).toBe("off");
    w.stop();
  });

  it("missing CLI → not-installed with the fix message", async () => {
    const f = fakeAdapter("not-installed");
    const { w, states } = watch(f);
    w.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.current()).toMatchObject({ state: "not-installed", self: null, nodes: [] });
    expect(w.current().message).toMatch(/install/i);
    expect(states()).toEqual(["not-installed"]);
    w.stop();
  });

  it("a connecting reading shows connecting", async () => {
    const f = fakeAdapter("connecting");
    const { w } = watch(f);
    w.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.current().state).toBe("connecting");
    w.stop();
  });
});
