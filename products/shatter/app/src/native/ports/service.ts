// T9: Open port in the main process. The scan runs here over node:net (R8: only when the window asks, only on a node
// of the mesh as the VPN shows it now). A PortConnection the window or `shatter open-port` opens is checked here too
// (a node of the mesh, by name or address) and kept per session, so T8's VNC service can find a vnc one by id like a
// saved shortcut (and applies its own rules: this PC or a mesh node, at most 4 views). `shatter open-port` (the local
// port, T6) opens a port in the session in front: 409 without one, 404 for a host that is not a node of the mesh.
import { LocalRequestError } from "../local/index";
import type { Shortcut } from "../shortcut";
export { portShortcut, portShortcutId } from "./parse";
import type { VpnSnapshot } from "../vpnWatcher";
import { portKind, portShortcut, validNode, type PortKind } from "./parse";
import { createScanner, findNode, type ScanResult, type ScannerDeps, type TailnetNode } from "./scanner";

export interface PortsServiceDeps {
  vpn(): VpnSnapshot;
  net: ScannerDeps["net"];
  /** Tests only (SHATTER_E2E=1): SHATTER_SCAN_HOSTS (node name → address to connect to) and SHATTER_SCAN_PORTS. */
  scanHosts?: Record<string, string>;
  scanPorts?: number[];
  /** `shatter open-port`: tell the window to open node:port in that session. */
  onOpen(e: { sessionId: string; node: string; port: number }): void;
}

/** What main keeps of an opened port: the node's mesh name and the port. */
export interface PortTarget {
  node: string;
  port: number;
}
/** What main keeps per session: the target and its kind (only vnc ones are VNC-openable by id). */
type KeptPort = PortTarget & { kind: PortKind };

export interface PortsService {
  scan(node: string): Promise<ScanResult>;
  /** Checks node:port (a node of the mesh) and keeps it for the session; resolves with the node's mesh name. */
  connect(sessionId: string, node: string, port: number, kind?: PortKind): PortTarget;
  /** The session's vnc PortConnections as shortcuts for T8's VNC service (id `port-<node>-<port>`). */
  shortcuts(sessionId: string): Shortcut[];
  setActive(sessionId: string | null): void;
  /** The local port's POST /open-port. */
  openPort(target: { node: string; port: number }): void;
}

/** Parse SHATTER_SCAN_HOSTS / SHATTER_SCAN_PORTS (JSON); a bad value is ignored. */
export function readScanEnv(env: Record<string, string | undefined>): { scanHosts?: Record<string, string>; scanPorts?: number[] } {
  const out: { scanHosts?: Record<string, string>; scanPorts?: number[] } = {};
  try {
    const h: unknown = env.SHATTER_SCAN_HOSTS ? JSON.parse(env.SHATTER_SCAN_HOSTS) : null;
    if (h && typeof h === "object" && !Array.isArray(h)) out.scanHosts = Object.fromEntries(Object.entries(h).filter((e): e is [string, string] => typeof e[1] === "string"));
  } catch {
    /* ignored */
  }
  try {
    const p: unknown = env.SHATTER_SCAN_PORTS ? JSON.parse(env.SHATTER_SCAN_PORTS) : null;
    if (Array.isArray(p) && p.length && p.every((n) => Number.isInteger(n) && n >= 1 && n <= 65535)) out.scanPorts = p as number[];
  } catch {
    /* ignored */
  }
  return out;
}

export function createPortsService(deps: PortsServiceDeps): PortsService {
  let active: string | null = null;
  const bySession = new Map<string, KeptPort[]>();
  /** The mesh's nodes while it is connected (Self first); none otherwise. */
  const nodes = (): TailnetNode[] => {
    const v = deps.vpn();
    return v.state === "connected" ? v.nodes.map((n) => ({ name: n.name, address: n.address, online: n.online })) : [];
  };
  const scanner = createScanner({
    net: deps.net,
    nodes,
    ports: deps.scanPorts,
    dialAddress: deps.scanHosts ? (n) => deps.scanHosts?.[n.name] ?? n.address : undefined,
  });
  const meshNode = (node: string): TailnetNode => {
    const n = typeof node === "string" && validNode(node.trim()) ? findNode(nodes(), node) : null;
    if (!n) throw new LocalRequestError(404, `${String(node)} is not a node of your tailnet. Open port reaches only the tailnet's nodes: connect the mesh VPN, or check the name.`);
    return n;
  };
  const validPort = (p: unknown): p is number => typeof p === "number" && Number.isInteger(p) && p >= 1 && p <= 65535;

  const service: PortsService = {
    scan(node) {
      return scanner.scan(typeof node === "string" ? node : "");
    },
    connect(sessionId, node, port, kind) {
      if (typeof sessionId !== "string" || !sessionId) throw new Error("Open a session first: a port opens in the session in front.");
      if (!validPort(port)) throw new Error("The port is a whole number from 1 to 65535.");
      const n = meshNode(node);
      // The window knows Settings → VNC ports and says the kind; without it (the CLI) 5900–5903 are vnc.
      const k: PortKind = kind === "vnc" || kind === "web" ? kind : portKind(port);
      const list = (bySession.get(sessionId) ?? []).filter((x) => !(x.node === n.name && x.port === port));
      bySession.set(sessionId, [...list, { node: n.name, port, kind: k }]);
      return { node: n.name, port };
    },
    shortcuts(sessionId) {
      // Only as vnc (T8 opens them by id); a web PortConnection is never VNC-openable.
      return (bySession.get(sessionId) ?? []).filter((t) => t.kind === "vnc").map((t) => portShortcut({ node: t.node, port: t.port, kind: "vnc", target: `${t.node}:${t.port}` }));
    },
    setActive(sessionId) {
      active = typeof sessionId === "string" && sessionId ? sessionId : null;
    },
    openPort({ node, port }) {
      if (!active) throw new LocalRequestError(409, "No session is in front in Shatter: open a session, then run shatter open-port again.");
      const t = service.connect(active, node, port);
      deps.onOpen({ sessionId: active, node: t.node, port: t.port });
    },
  };
  return service;
}
