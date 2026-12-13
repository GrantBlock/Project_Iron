// T9: the port scanner (R8: only on request, only on Grant's tailnet nodes). `net` is passed in (node:net in the main
// process, an in-page fake in the browser dev build), so nothing here imports Node. Nothing runs until scan() is
// called: no socket, no timer, no schedule. A node is checked against the mesh as it is now (name ignoring case, or
// its address), must be online and must have a tailnet address (100.64.0.0/10 or fd7a:115c:a1e0::/48); the scanner
// connects to that address only (a test may map it to a loopback address, see `dialAddress`).
//   connect → open; ECONNREFUSED / ECONNRESET → closed; any other error, or nothing within timeoutMs → timeout.
// Every socket it opens is destroyed once its answer is known, and at the timeout.
import { COMMON_PORTS } from "./parse";

export type TailnetNode = { name: string; address: string; online: boolean };
export type PortState = "open" | "closed" | "timeout";
export type ScanResult = { node: string; address: string; results: { port: number; state: PortState }[]; open: number[] };

/** Per port (A: 800 ms) and sockets at once (A: 4). */
export const SCAN_TIMEOUT_MS = 800;
export const SCAN_CONCURRENCY = 4;

export class ScanRefusedError extends Error {
  readonly code: "not-tailnet" | "offline" | "bad-port";
  constructor(code: "not-tailnet" | "offline" | "bad-port", message: string) {
    super(message);
    this.name = "ScanRefusedError";
    this.code = code;
  }
}

export interface ScanSocket {
  once?(event: string, cb: (...a: unknown[]) => void): unknown;
  on(event: string, cb: (...a: unknown[]) => void): unknown;
  destroy(): unknown;
}

export interface ScannerDeps {
  net: { createConnection(opts: { host: string; port: number }): ScanSocket };
  /** The nodes the mesh VPN shows now (T3). */
  nodes(): readonly TailnetNode[];
  timeoutMs?: number;
  concurrency?: number;
  ports?: readonly number[];
  /** Tests only (SHATTER_SCAN_HOSTS): the address to connect to for a node that passed every check. */
  dialAddress?(node: TailnetNode): string;
}

export interface Scanner {
  scan(node: string, opts?: { ports?: readonly number[] }): Promise<ScanResult>;
}

/** 100.64.0.0/10 (Tailscale's CGNAT range) or fd7a:115c:a1e0::/48 (Tailscale's IPv6 range). */
export function isTailnetAddress(address: string): boolean {
  const a = address.trim().toLowerCase();
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
  if (v4) {
    const p = v4.slice(1).map(Number);
    return p.every((n) => n <= 255) && p[0] === 100 && p[1] >= 64 && p[1] <= 127;
  }
  return /^[0-9a-f:]+$/.test(a) && a.startsWith("fd7a:115c:a1e0:");
}

/** The node of the mesh that `name` names (its name ignoring case, or its address), or null. */
export function findNode(nodes: readonly TailnetNode[], name: string): TailnetNode | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  return nodes.find((x) => x.name.toLowerCase() === n) ?? nodes.find((x) => !!x.address && x.address.toLowerCase() === n) ?? null;
}

const validPort = (p: number) => Number.isInteger(p) && p >= 1 && p <= 65535;

export function createScanner(deps: ScannerDeps): Scanner {
  const timeoutMs = deps.timeoutMs ?? SCAN_TIMEOUT_MS;
  const concurrency = Math.max(1, deps.concurrency ?? SCAN_CONCURRENCY);

  const probe = (host: string, port: number) =>
    new Promise<PortState>((resolve) => {
      let done = false;
      let sock: ScanSocket | null = null;
      const finish = (state: PortState) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try {
          sock?.destroy();
        } catch {
          /* already gone */
        }
        resolve(state);
      };
      const timer = setTimeout(() => finish("timeout"), timeoutMs);
      try {
        sock = deps.net.createConnection({ host, port });
      } catch {
        finish("timeout");
        return;
      }
      sock.on("connect", () => finish("open"));
      sock.on("error", (e: unknown) => {
        const code = (e as { code?: unknown } | null)?.code;
        finish(code === "ECONNREFUSED" || code === "ECONNRESET" ? "closed" : "timeout");
      });
    });

  return {
    async scan(name, opts = {}) {
      const ports = [...(opts.ports ?? deps.ports ?? COMMON_PORTS)];
      if (!ports.length || !ports.every(validPort)) throw new ScanRefusedError("bad-port", "Ports are whole numbers from 1 to 65535.");
      const node = findNode(deps.nodes(), String(name ?? ""));
      if (!node || !isTailnetAddress(node.address)) throw new ScanRefusedError("not-tailnet", `Shatter scans only the nodes of your tailnet, and ${name || "that"} is not one.`);
      if (!node.online) throw new ScanRefusedError("offline", `${node.name} is offline.`);
      const host = deps.dialAddress ? deps.dialAddress(node) : node.address;
      const states: PortState[] = new Array(ports.length);
      let next = 0;
      const worker = async () => {
        while (next < ports.length) {
          const i = next++;
          states[i] = await probe(host, ports[i]);
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, ports.length) }, worker));
      const results = ports.map((port, i) => ({ port, state: states[i] }));
      const open = [...new Set(results.filter((r) => r.state === "open").map((r) => r.port))].sort((a, b) => a - b);
      return { node: node.name, address: node.address, results, open };
    },
  };
}
