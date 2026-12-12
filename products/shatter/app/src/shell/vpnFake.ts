// T3, test only: the in-page fake mesh VPN for the browser e2e (e2e/t3-vpn.spec.ts). Loaded only by vpn.ts in a dev
// build with ?fakeVpn=1 and no window.shatter; never in a production or Electron build. It fakes the CLI's
// `status --json` / `up` / `down` and runs them through the real adapter (adapters/tailscale.ts) and the real
// watcher (vpnWatcher.ts). Placeholder node names only.
import { createTailscale, type Exec } from "../native/adapters/tailscale";
import { createVpnWatcher, type VpnSnapshot } from "../native/vpnWatcher";
import type { VpnBackend } from "./vpn";

export interface FakeVpnControl {
  backend: string;
  connectDelayMs: number;
  drop(): void;
  set(p: { backend?: string }): void;
}

const SELF = { name: "pc-1", address: "100.64.0.1", os: "windows" };
const PEERS = [
  { name: "pc-2", address: "100.64.0.2", online: true, os: "windows" },
  { name: "pc-3", address: "100.64.0.3", online: false, os: "windows" },
];

export function createFakeVpn(win: Window): VpnBackend {
  const control: FakeVpnControl = {
    backend: "Stopped",
    connectDelayMs: 1500,
    drop() {
      control.backend = "Stopped";
    },
    set(p) {
      if (typeof p?.backend === "string") control.backend = p.backend;
    },
  };
  const node = (n: { name: string; address: string; os: string }, online: boolean) => ({ HostName: n.name, DNSName: `${n.name}.example-tailnet.ts.net.`, OS: n.os, TailscaleIPs: [n.address], Online: online });
  const exec: Exec = async (_cmd, args) => {
    const cmd = args.join(" ");
    if (cmd === "status --json") {
      const running = control.backend === "Running";
      const status = {
        BackendState: control.backend,
        Self: node(SELF, running),
        Peer: running ? Object.fromEntries(PEERS.map((p, i) => [`peer-${i}`, node(p, p.online)])) : null,
      };
      return { stdout: JSON.stringify(status), stderr: "", code: 0 };
    }
    if (cmd === "up") {
      control.backend = "Starting";
      await new Promise((r) => setTimeout(r, control.connectDelayMs));
      if (control.backend === "Starting") control.backend = "Running";
      return { stdout: "", stderr: "", code: 0 };
    }
    if (cmd === "down") {
      control.backend = "Stopped";
      return { stdout: "", stderr: "", code: 0 };
    }
    return { stdout: "", stderr: `unsupported: ${cmd}`, code: 2 };
  };

  const listeners = new Set<(s: VpnSnapshot) => void>();
  const watcher = createVpnWatcher({ adapter: createTailscale({ exec, bin: "tailscale" }), onChange: (s) => listeners.forEach((l) => l(s)) });
  watcher.start();
  const w = win as unknown as { __shatterFake?: Record<string, unknown> & { vpn?: FakeVpnControl } };
  const exposed = { vpn: control };

  return {
    kind: "fake",
    status: async () => watcher.current(),
    connect: async () => {
      await watcher.connect();
      return watcher.current();
    },
    disconnect: async () => {
      await watcher.disconnect();
      return watcher.current();
    },
    // Exposed by the backend the shell keeps (it subscribes), so React's double effect in dev never leaves the
    // page with a closed fake.
    subscribe(l) {
      // T7: added to the other fakes' doors (?fake&fakeVpn=1), never in place of them.
      w.__shatterFake = { ...(w.__shatterFake ?? {}), ...exposed };
      listeners.add(l);
      return () => listeners.delete(l);
    },
    close() {
      watcher.stop();
      listeners.clear();
      if (w.__shatterFake?.vpn === control) {
        const rest = Object.fromEntries(Object.entries(w.__shatterFake).filter(([k]) => k !== "vpn"));
        if (Object.keys(rest).length) w.__shatterFake = rest;
        else delete w.__shatterFake;
      }
    },
  };
}
