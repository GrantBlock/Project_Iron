// SPDX-License-Identifier: Apache-2.0
import Fastify, { type FastifyInstance } from "fastify";

export const AGENT_VERSION = "0.1.0";
const HOST = "127.0.0.1";

export type CoreState = "unknown" | "reachable" | "unreachable";

export interface AgentOptions {
  port?: number;
  coreUrl: string;
  coreTimeoutMs?: number;
}

export interface Agent {
  app: FastifyInstance;
  listen(): Promise<{ url: string }>;
  close(): Promise<void>;
}

export async function checkCore(coreUrl: string, timeoutMs = 500): Promise<CoreState> {
  try {
    const res = await fetch(`${coreUrl}/api/v1/health`, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok ? "reachable" : "unreachable";
  } catch {
    return "unreachable";
  }
}

export function createAgent(opts: AgentOptions): Agent {
  const app = Fastify({ logger: false });

  app.get("/api/v1/agent/status", async () => ({
    ok: true as const,
    version: AGENT_VERSION,
    core: await checkCore(opts.coreUrl, opts.coreTimeoutMs),
  }));

  return {
    app,
    async listen() {
      await app.listen({ host: HOST, port: opts.port ?? 0 });
      const addr = app.server.address();
      const port = typeof addr === "object" && addr ? addr.port : opts.port;
      return { url: `http://${HOST}:${port}` };
    },
    async close() {
      await app.close();
    },
  };
}
