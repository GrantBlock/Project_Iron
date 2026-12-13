// T8: the WebSocket-to-VNC bridge (websockify-style) on the Shatter host's server (D3, D18). noVNC (or a Connected
// PC's main process) opens `ws://<host>:<port>/vnc?target=<host>:<port>`; the bridge opens one TCP connection to that
// target and copies bytes both ways, unchanged, with no framing of its own.
//   - Only `/vnc` upgrades are handled; any other path is left to other upgrade handlers (answered 404 only when the
//     bridge is the server's only upgrade handler, so the request is not left hanging).
//   - `authorize` (the host server's own access-password check, the same as every other route): 401 when it fails.
//   - A malformed target, or one `allow` refuses (a configured vnc shortcut on the mesh: the caller's rule), is
//     answered 403 at the upgrade, and no TCP connection is attempted. More than `maxConnections` at once: 503.
//   - Either side closing closes the other. close() ends every connection and stops handling upgrades.
//   - The bytes are never looked at, stored or logged (VNC passwords pass through).
import { connect as netConnect, type Socket } from "node:net";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { acceptUpgrade, isWsRequest, refuseUpgrade, type WsConnection } from "./ws";
import { parseVncTarget } from "./target";

export interface VncBridgeOptions {
  allow(host: string, port: number): boolean | Promise<boolean>;
  /** The server's own authentication (default: none, e.g. the unit tests). */
  authorize?(req: IncomingMessage): boolean | Promise<boolean>;
  /** Open bridged connections at most (A: 4). */
  maxConnections?: number;
  /** The TCP connect (default Node's net.connect). */
  connect?(port: number, host: string): Socket;
  /** The address to dial for an allowed target (default: the target's host), e.g. a mesh node's address for its name. */
  resolve?(host: string): string;
  /** No TCP connection within this long closes the WebSocket (A: 10 s). */
  connectTimeoutMs?: number;
  /** No byte either way for this long closes both sides (A: 30 min; a still screen sends nothing). */
  idleTimeoutMs?: number;
}

export interface VncBridge {
  attach(server: Server): void;
  close(): void;
  /** Open bridged connections now. */
  open(): number;
}

export const VNC_PATH = "/vnc";
export const MAX_VNC_CONNECTIONS = 4;
export const CONNECT_TIMEOUT_MS = 10_000;
export const IDLE_TIMEOUT_MS = 30 * 60_000;

/** The bridge's target: host:port with an explicit port (the window fills in the default port before it asks). */
export function bridgeTarget(raw: string | null): { host: string; port: number } | null {
  if (!raw) return null;
  const t = parseVncTarget(raw, 0);
  return t && t.port > 0 ? t : null;
}

export function createVncBridge(options: VncBridgeOptions): VncBridge {
  const max = options.maxConnections ?? MAX_VNC_CONNECTIONS;
  const dial = options.connect ?? ((port: number, host: string) => netConnect({ port, host }));
  const live = new Set<{ ws: WsConnection; tcp: Socket }>();
  let closed = false;

  const handle = async (req: IncomingMessage, socket: Duplex, head: Buffer, server: Server) => {
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://bridge");
    } catch {
      url = new URL("http://bridge/");
    }
    if (url.pathname !== VNC_PATH) {
      // Not ours: another upgrade handler may take it; with none, say so instead of leaving it hanging.
      if (server.listenerCount("upgrade") <= 1) refuseUpgrade(socket, 404, "Not Found");
      return;
    }
    socket.on("error", () => undefined);
    if (closed) return refuseUpgrade(socket, 503, "Service Unavailable");
    if (options.authorize && !(await options.authorize(req))) return refuseUpgrade(socket, 401, "Unauthorized");
    const target = bridgeTarget(url.searchParams.get("target"));
    if (!target || !(await options.allow(target.host, target.port))) return refuseUpgrade(socket, 403, "Forbidden");
    if (!isWsRequest(req)) return refuseUpgrade(socket, 400, "Bad Request");
    if (closed || socket.destroyed) return refuseUpgrade(socket, 503, "Service Unavailable");
    if (live.size >= max) return refuseUpgrade(socket, 503, "Service Unavailable");
    // The WebSocket opens first; a target that cannot be reached then closes it (what noVNC expects of websockify).
    const ws = acceptUpgrade(req, socket, head);
    const tcp = dial(target.port, options.resolve ? options.resolve(target.host) : target.host);
    tcp.setNoDelay?.(true);
    const pair = { ws, tcp };
    live.add(pair);
    const end = () => {
      clearTimeout(connectTimer);
      live.delete(pair);
      tcp.destroy();
      ws.close();
    };
    const connectTimer = setTimeout(end, options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS);
    tcp.once("connect", () => {
      clearTimeout(connectTimer);
      // Idle: no byte read or written on the TCP side (both directions pass through it).
      tcp.setTimeout(options.idleTimeoutMs ?? IDLE_TIMEOUT_MS, end);
    });
    // Backpressure both ways: a full buffer on one side pauses reading on the other until it drains.
    ws.onMessage((d) => {
      if (!tcp.destroyed && !tcp.write(d)) ws.pause();
    });
    tcp.on("drain", () => ws.resume());
    ws.onDrain(() => tcp.resume());
    ws.onClose(end);
    tcp.on("data", (d: Buffer) => {
      if (!ws.send(d)) tcp.pause();
    });
    tcp.on("end", end);
    tcp.on("close", end);
    tcp.on("error", end);
  };

  const attached = new Map<Server, (req: IncomingMessage, socket: Duplex, head: Buffer) => void>();

  return {
    attach(server) {
      if (closed || attached.has(server)) return;
      const l = (req: IncomingMessage, socket: Duplex, head: Buffer) => void handle(req, socket, head, server).catch(() => refuseUpgrade(socket, 500, "Internal Server Error"));
      attached.set(server, l);
      server.on("upgrade", l);
    },
    close() {
      closed = true;
      for (const [server, l] of attached) server.off("upgrade", l);
      attached.clear();
      for (const p of [...live]) {
        live.delete(p);
        p.tcp.destroy();
        p.ws.close(1001);
      }
    },
    open: () => live.size,
  };
}
