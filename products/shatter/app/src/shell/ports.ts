// T9: where Open port's scan and checks come from (the pattern of vpn.ts / vnc.ts).
//   - desktop app: window.shatter.ports (main scans over node:net and checks each node against the mesh);
//   - dev build only, with ?fake or ?fakeVpn=1 and no window.shatter: the real scanner over an in-page fake `net`
//     (portsFake.ts, window.__shatterFake.ports), loaded with a dynamic import inside an import.meta.env.DEV branch so
//     a production build drops it;
//   - any other browser: no scan (the desktop app scans); typed ports still open against the mesh the page knows.
import type { ScanResult, ShatterBridge } from "../native/bridge";
import { findNode, type TailnetNode } from "../native/ports/scanner";

export interface PortsBackend {
  readonly kind: "desktop" | "fake" | "none";
  /** Scan one node (R8: only on a click). `nodes` is the mesh as the window shows it (the fake checks against it). */
  scan(node: string, nodes: readonly TailnetNode[]): Promise<ScanResult>;
  /** Check node:port (a node of the mesh) and keep it for the session; resolves with the node's mesh name. */
  connect(sessionId: string, node: string, port: number, nodes: readonly TailnetNode[], kind: "web" | "vnc"): Promise<{ node: string; port: number }>;
  /** `shatter open-port` (desktop only). */
  onOpen(listener: (e: { sessionId: string; node: string; port: number }) => void): () => void;
  close(): void;
}

export const NOT_A_NODE = (node: string) => `${node} is not a node of your tailnet. Open port reaches only the tailnet's nodes: connect the mesh VPN, or check the name.`;

/** The window's own check: a node of the mesh as it shows it now (name ignoring case, or address). */
export async function localConnect(node: string, port: number, nodes: readonly TailnetNode[]) {
  const n = findNode(nodes, node);
  if (!n) throw new Error(NOT_A_NODE(node));
  return { node: n.name, port };
}

const none: PortsBackend = {
  kind: "none",
  scan: async () => {
    throw new Error("Scanning runs in the Shatter desktop app.");
  },
  connect: (_sid, node, port, nodes) => localConnect(node, port, nodes),
  onOpen: () => () => undefined,
  close: () => undefined,
};

export function desktopPorts(api: ShatterBridge["ports"]): PortsBackend {
  return {
    kind: "desktop",
    scan: (node) => api.scan(node),
    connect: (sid, node, port, _nodes, kind) => api.connect(sid, node, port, kind),
    onOpen: (l) => api.onOpen(l),
    close: () => undefined,
  };
}

/** The test-only fake is wanted: dev build, not Electron, ?fake or ?fakeVpn=1. */
export const wantsFakePorts = (search: string, dev: boolean, bridge: unknown) => {
  if (!dev || bridge) return false;
  const q = new URLSearchParams(search);
  return q.has("fake") || q.get("fakeVpn") === "1";
};

export async function loadPortsBackend(search: string, bridge: ShatterBridge | undefined): Promise<PortsBackend> {
  if (bridge?.ports) return desktopPorts(bridge.ports);
  if (import.meta.env.DEV) {
    if (wantsFakePorts(search, true, bridge)) {
      const { createFakePorts } = await import("./portsFake");
      return createFakePorts(window);
    }
  }
  return none;
}
