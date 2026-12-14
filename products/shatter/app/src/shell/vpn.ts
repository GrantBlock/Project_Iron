// T3: where the window's mesh VPN state comes from.
//   - desktop app: window.shatter.vpn (the main process runs the watcher over the Tailscale CLI);
//   - dev build only, with ?fakeVpn=1 and no window.shatter: the real watcher over an in-page fake (vpnFake.ts, for
//     the browser e2e). The fake is loaded with a dynamic import inside an import.meta.env.DEV branch, so a
//     production build drops it;
//   - any other browser: no VPN control (Off, Connect disabled).
import type { ShatterBridge, VpnSnapshot } from "../native/bridge";

export interface VpnBackend {
  readonly kind: "desktop" | "fake" | "none";
  status(): Promise<VpnSnapshot>;
  connect(): Promise<VpnSnapshot>;
  disconnect(): Promise<VpnSnapshot>;
  subscribe(listener: (s: VpnSnapshot) => void): () => void;
  close(): void;
}

export const VPN_OFF: VpnSnapshot = { state: "off", self: null, nodes: [] };

export const BROWSER_VPN_MESSAGE = "The mesh VPN is controlled from the Shatter desktop app.";

const none: VpnBackend = {
  kind: "none",
  status: async () => ({ ...VPN_OFF, nodes: [] }),
  connect: async () => {
    throw new Error(BROWSER_VPN_MESSAGE);
  },
  disconnect: async () => ({ ...VPN_OFF, nodes: [] }),
  subscribe: () => () => undefined,
  close: () => undefined,
};

export function desktopVpn(vpn: ShatterBridge["vpn"]): VpnBackend {
  return { kind: "desktop", status: () => vpn.status(), connect: () => vpn.connect(), disconnect: () => vpn.disconnect(), subscribe: (l) => vpn.onChange(l), close: () => undefined };
}

/** The test-only fake is wanted: dev build, not Electron, ?fakeVpn=1. */
export const wantsFake = (search: string, dev: boolean, bridge: unknown) => dev && !bridge && new URLSearchParams(search).get("fakeVpn") === "1";

export async function loadVpnBackend(search: string, bridge: ShatterBridge | undefined): Promise<VpnBackend> {
  if (bridge?.vpn) return desktopVpn(bridge.vpn);
  if (import.meta.env.DEV) {
    if (wantsFake(search, true, bridge)) {
      const { createFakeVpn } = await import("./vpnFake");
      return createFakeVpn(window);
    }
  }
  return none;
}

/** What the hook gives: name, address and online only (no OS, no login). */
export function hookVpn(s: VpnSnapshot | undefined) {
  const v = s ?? VPN_OFF;
  const node = (n: { name: string; address: string; online: boolean }) => ({ name: n.name, address: n.address, online: n.online });
  return { state: v.state, self: v.self ? node(v.self) : null, nodes: v.nodes.map(node) };
}
