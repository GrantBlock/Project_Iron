// SPDX-License-Identifier: AGPL-3.0-only
// NT11 wiring: remote sessions + ports, one ticker, and raw request/upgrade dispatch ahead of Fastify
// (the ticketed session WebSocket and the `*.ports` proxy never go through the bearer-token hook).
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance } from "fastify";
import type { Clock } from "../identity";
import type { PublishInput } from "../events";
import type { RelayResult } from "../devices/registry";
import { createRemote } from "./sessions";
import { createPorts, defaultPorts, migratePorts, type PortsAdapter } from "./ports";
import { createWebsockify, type WebsockifyAdapter } from "./websockify";
import { targetCheck } from "./targets";

export { migratePorts };
export interface RemoteModuleDeps {
  db: () => DatabaseSync;
  clock: Clock;
  publish(e: PublishInput): unknown;
  relay(deviceId: string, name: string, args: unknown): Promise<RelayResult>;
  websockify?: WebsockifyAdapter;
  ports?: PortsAdapter;
  publicHost?: string;
  tickMs?: number;
  /** Test-only exact hosts added to the tailnet target check (ignored unless testHook). */
  testAllowTargets?: string[];
  testHook?: boolean;
}

export function createRemoteModule(deps: RemoteModuleDeps) {
  const targetAllowed = targetCheck(deps.testHook === true ? deps.testAllowTargets ?? [] : []);
  const remote = createRemote({ ...deps, targetAllowed, websockify: deps.websockify ?? createWebsockify() });
  const ports = createPorts({ ...deps, adapter: deps.ports ?? defaultPorts(), targetAllowed, publicHost: deps.publicHost ?? "netting.localhost" });
  let timer: NodeJS.Timeout | undefined;

  function register(app: FastifyInstance) {
    remote.register(app);
    ports.register(app);
    app.addHook("onReady", async () => {
      const srv = app.server;
      const reqs = srv.listeners("request") as Array<(q: IncomingMessage, s: ServerResponse) => void>;
      srv.removeAllListeners("request");
      srv.on("request", (q: IncomingMessage, s: ServerResponse) => { if (!ports.handleRequest(q, s)) for (const l of reqs) l.call(srv, q, s); });
      const ups = srv.listeners("upgrade") as Array<(q: IncomingMessage, s: Duplex, h: Buffer) => void>;
      srv.removeAllListeners("upgrade");
      srv.on("upgrade", (q: IncomingMessage, s: Duplex, h: Buffer) => {
        if (ports.handleUpgrade(q, s, h) || remote.upgrade(q, s, h)) return;
        for (const l of ups) l.call(srv, q, s, h);
      });
      timer = setInterval(() => { remote.tick(); ports.tick(); }, deps.tickMs ?? 1000);
      timer.unref();
    });
    app.addHook("preClose", async () => { if (timer) clearInterval(timer); timer = undefined; await remote.shutdown(); });
  }

  return { register, onRevoke: (deviceId: string) => remote.onRevoke(deviceId) };
}
