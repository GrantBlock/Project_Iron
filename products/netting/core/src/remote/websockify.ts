// SPDX-License-Identifier: AGPL-3.0-only
// Websockify adapter (SPEC 2.9; TEST-CONTRACT NT11): one bridge per remote session, WebSocket bytes <-> the PC's VNC TCP port.
// (A) In-process bridge with node:net; a fake can stand in through CoreOptions.adapters.websockify.
import net from "node:net";
import type { WebSocket } from "ws";

export interface BridgeHooks { onActivity(): void; onClose(): void }
export interface Bridge {
  sessionId: string;
  target: { host: string; port: number };
  /** Connects one accepted WebSocket to the target. */
  attach(ws: WebSocket, hooks: BridgeHooks): void;
  stop(): Promise<void>;
}
export interface WebsockifyAdapter { start(sessionId: string, target: { host: string; port: number }): Promise<Bridge> }

export function createWebsockify(): WebsockifyAdapter {
  return {
    async start(sessionId, target) {
      const conns = new Set<{ ws: WebSocket; sock: net.Socket }>();
      let stopped = false;
      const attach = (ws: WebSocket, hooks: BridgeHooks) => {
        if (stopped) { ws.close(1001, "ended"); return; }
        const sock = net.connect(target.port, target.host);
        const c = { ws, sock };
        conns.add(c);
        let closed = false;
        const done = () => {
          if (closed) return;
          closed = true;
          conns.delete(c);
          sock.destroy();
          try { ws.close(1000, "closed"); } catch { /* */ }
          hooks.onClose();
        };
        ws.on("message", (d: Buffer | ArrayBuffer | Buffer[]) => {
          hooks.onActivity();
          const buf = Array.isArray(d) ? Buffer.concat(d) : Buffer.from(d as Buffer);
          sock.write(buf);
        });
        sock.on("data", (d) => { hooks.onActivity(); if (ws.readyState === 1) ws.send(d, { binary: true }); });
        ws.on("close", done);
        ws.on("error", done);
        sock.on("close", done);
        sock.on("error", () => { /* close follows */ });
      };
      const stop = async () => {
        stopped = true;
        for (const c of [...conns]) { c.sock.destroy(); try { c.ws.close(1001, "ended"); } catch { /* */ } }
        conns.clear();
      };
      return { sessionId, target, attach, stop };
    },
  };
}
