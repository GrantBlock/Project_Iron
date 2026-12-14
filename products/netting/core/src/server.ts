// SPDX-License-Identifier: AGPL-3.0-only
import Fastify, { type FastifyInstance } from "fastify";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { openDb, migrate, getMeta } from "./db";
import { CORE_VERSION } from "./version";
import { createIdentity, type Clock } from "./identity";
import { createEvents, type FeedEvent, type PublishInput } from "./events";
import { noopHeadscale, type HeadscaleAdapter } from "./adapters/headscale";
import { createDevices, migrateDevices } from "./devices/registry";
import { noopAi, memorySecrets, type AiAdapter, type SecretsAdapter } from "./ai/adapters";
import { createAiRouter, ensureAiTables, type AiLogEntry } from "./ai/router";
import { createFirstRun } from "./firstRun";

export interface CoreOptions {
  dataDir: string;
  host?: string;
  port?: number;
  /** Test-only routes under /__netting. Refused unless host is loopback. */
  testHook?: boolean;
  /** With testHook: create an admin user and bootstrap device; GET /__netting/bootstrap returns its token. */
  bootstrapAdmin?: boolean;
  adapters?: { headscale?: HeadscaleAdapter; ai?: AiAdapter; secrets?: SecretsAdapter };
  /** Receives each AI request log entry (ids, timing, token counts; never bodies). Default no-op (A). */
  aiLog?: (e: AiLogEntry) => void;
  clock?: Clock;
  /** SSE heartbeat interval (default 15000, capped at 25000). */
  sseHeartbeatMs?: number;
  /** Event backlog retention (A): newest `maxEvents` per core (default 1000). */
  eventRetention?: { maxEvents?: number };
  /** D5 first-run page: GET /setup to loopback peers only (default false). */
  firstRun?: boolean;
  /** First-run completion marker (default /var/lib/netting/setup-done). */
  setupMarkerPath?: string;
}

export interface Core {
  app: FastifyInstance;
  listen(): Promise<{ url: string }>;
  close(): Promise<void>;
  /** In-process publisher for the event feed (SPEC 3.2). */
  events: { publish(e: PublishInput): FeedEvent; openStreams(): number };
  /** Ends first-run: writes the setup marker; /setup is 404 from then on. */
  completeSetup(): Promise<void>;
}

export function isLoopback(host: string): boolean {
  return host === "localhost" || host === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

export function createCore(opts: CoreOptions): Core {
  const host = opts.host ?? "127.0.0.1";
  const port = opts.port ?? 0;
  if (opts.testHook === true && !isLoopback(host)) {
    throw new Error("testHook is only allowed when core binds a loopback address");
  }
  const clock: Clock = opts.clock ?? { now: () => Date.now() };
  const started = Date.now();
  const app = Fastify({ logger: false });
  let db: DatabaseSync | undefined;
  const getDb = () => { if (!db) throw new Error("core is not listening"); return db; };

  const headscale = opts.adapters?.headscale ?? noopHeadscale();
  const events = createEvents({
    db: getDb, clock, heartbeatMs: opts.sseHeartbeatMs, maxEvents: opts.eventRetention?.maxEvents,
    onWatch: (nodeId, who) => devices.watch(nodeId, who),
  });
  const devices = createDevices({ db: getDb, clock, headscale, publish: (e) => events.publish(e) });
  const identity = createIdentity({
    db: getDb, clock, headscale,
    onRevoke: (deviceId) => { events.closeDevice(deviceId); devices.closeDevice(deviceId); },
  });
  identity.register(app);
  createAiRouter({ db: getDb, clock, ai: opts.adapters?.ai ?? noopAi(), secrets: opts.adapters?.secrets ?? memorySecrets(), log: opts.aiLog ?? (() => {}) })
    .register(app, { testHook: opts.testHook === true });
  events.register(app);
  const firstRun = createFirstRun({ enabled: opts.firstRun === true, markerPath: opts.setupMarkerPath });
  firstRun.register(app);
  devices.register(app);
  app.addHook("preClose", async () => events.closeAll());
  let bootstrap: { userId: string; token: string } | undefined;

  app.get("/api/v1/health", async () => ({
    ok: true as const,
    version: CORE_VERSION,
    uptimeS: Math.floor((Date.now() - started) / 1000),
  }));

  if (opts.testHook === true) {
    app.get("/__netting/state", async () => ({
      ok: true,
      schemaVersion: db ? Number(getMeta(db, "schema_version")) : null,
    }));
    if (opts.bootstrapAdmin === true) {
      app.get("/__netting/bootstrap", async (_req, reply) => {
        if (!bootstrap) return reply.code(404).send({ code: "not_found", message: "No bootstrap admin" });
        return bootstrap;
      });
    }
  }

  return {
    app,
    events: { publish: (e) => events.publish(e), openStreams: () => events.openStreams() },
    completeSetup: () => firstRun.complete(),
    async listen() {
      mkdirSync(opts.dataDir, { recursive: true });
      db = openDb(join(opts.dataDir, "netting.db"));
      migrate(db);
      migrateDevices(db);
      ensureAiTables(db);
      if (opts.testHook === true && opts.bootstrapAdmin === true) bootstrap = identity.bootstrap();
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
      bootstrap = undefined;
    },
  };
}
