// SPDX-License-Identifier: AGPL-3.0-only
import Fastify, { type FastifyInstance } from "fastify";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { openDb, migrate, getMeta } from "./db";
import { CORE_VERSION } from "./version";

export interface CoreOptions {
  dataDir: string;
  host?: string;
  port?: number;
  testHook?: boolean;
}

export interface Core {
  app: FastifyInstance;
  listen(): Promise<{ url: string }>;
  close(): Promise<void>;
}

export function createCore(opts: CoreOptions): Core {
  const host = opts.host ?? "127.0.0.1";
  const port = opts.port ?? 0;
  const started = Date.now();
  const app = Fastify({ logger: false });
  let db: DatabaseSync | undefined;

  app.get("/api/v1/health", async () => ({
    ok: true as const,
    version: CORE_VERSION,
    uptimeS: Math.floor((Date.now() - started) / 1000),
  }));

  if (opts.testHook === true) {
    app.get("/__netting/state", async () => ({
      ok: true,
      dataDir: opts.dataDir,
      schemaVersion: db ? Number(getMeta(db, "schema_version")) : null,
    }));
  }

  return {
    app,
    async listen() {
      mkdirSync(opts.dataDir, { recursive: true });
      db = openDb(join(opts.dataDir, "netting.db"));
      migrate(db);
      await app.listen({ host, port });
      const addr = app.server.address();
      const actualPort = typeof addr === "object" && addr ? addr.port : port;
      const urlHost = host.includes(":") ? `[${host}]` : host;
      return { url: `http://${urlHost}:${actualPort}` };
    },
    async close() {
      await app.close();
      db?.close();
      db = undefined;
    },
  };
}
