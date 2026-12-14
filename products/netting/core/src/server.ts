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
import { localDisk, type DiskAdapter } from "./adapters/disk";
import { createFiles } from "./files/store";
import { createDevices, migrateDevices } from "./devices/registry";
import { createClips, migrateClips } from "./clips/clips";
import { noopAi, memorySecrets, type AiAdapter, type SecretsAdapter } from "./ai/adapters";
import { createAiRouter, ensureAiTables, type AiLogEntry } from "./ai/router";
import { createSchedules, migrateSchedules } from "./schedules/store";
import { registerDav } from "./schedules/dav";

export interface CoreOptions {
  dataDir: string;
  host?: string;
  port?: number;
  /** Test-only routes under /__netting. Refused unless host is loopback. */
  testHook?: boolean;
  /** With testHook: create an admin user and bootstrap device; GET /__netting/bootstrap returns its token. */
  bootstrapAdmin?: boolean;
  adapters?: { headscale?: HeadscaleAdapter; ai?: AiAdapter; secrets?: SecretsAdapter; disk?: DiskAdapter };
  /** Receives each AI request log entry (ids, timing, token counts; never bodies). Default no-op (A). */
  aiLog?: (e: AiLogEntry) => void;
  clock?: Clock;
  /** SSE heartbeat interval (default 15000, capped at 25000). */
  sseHeartbeatMs?: number;
  /** Event backlog retention (A): newest `maxEvents` per core (default 1000). */
  eventRetention?: { maxEvents?: number };
  /** NT06: each user's Shared quota in bytes (default 50 GiB (A)). */
  defaultQuotaBytes?: number;
  /** NT12: Radicale base URL behind /dav/ (A); without it /dav/ answers 501. */
  radicaleUrl?: string;
}

export interface Core {
  app: FastifyInstance;
  listen(): Promise<{ url: string }>;
  close(): Promise<void>;
  /** In-process publisher for the event feed (SPEC 3.2). */
  events: { publish(e: PublishInput): FeedEvent; openStreams(): number };
  /** NT06: purges expired Trash with the injected clock (an hourly timer calls it too). */
  maintenance: { run(): Promise<unknown> };
  /** NT12: in-process seeding of run agents and schedules. */
  schedules: { seed(input: { runAgents?: readonly object[]; schedules?: readonly object[] }): Promise<void> };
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
  devices.register(app);
  const files = createFiles({
    db: getDb, clock, dataDir: opts.dataDir, disk: opts.adapters?.disk ?? localDisk(opts.dataDir),
    quotaBytes: opts.defaultQuotaBytes, publish: (e) => events.publish(e),
  });
  files.register(app);
  createClips({ db: getDb, clock, publish: (e) => events.publish(e), relay: (d, n, a) => devices.relay(d, n, a) }).register(app);
  const schedules = createSchedules({ db: getDb, clock, publish: (e) => events.publish(e) });
  schedules.register(app);
  registerDav(app, { radicaleUrl: opts.radicaleUrl, authenticate: (req) => identity.authenticate(req) });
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
    maintenance: { async run() { await files.maintenance.run(); return { schedules: await schedules.maintenance() }; } },
    schedules: { seed: (i) => schedules.seed(i) },
    async listen() {
      mkdirSync(opts.dataDir, { recursive: true });
      db = openDb(join(opts.dataDir, "netting.db"));
      migrate(db);
      migrateDevices(db);
      migrateClips(db);
      ensureAiTables(db);
      migrateSchedules(db);
      files.start();
      schedules.start();
      if (opts.testHook === true && opts.bootstrapAdmin === true) bootstrap = identity.bootstrap();
      await app.listen({ host, port });
      const addr = app.server.address();
      const actualPort = typeof addr === "object" && addr ? addr.port : port;
      const urlHost = host.includes(":") ? `[${host}]` : host;
      return { url: `http://${urlHost}:${actualPort}` };
    },
    async close() {
      files.stop();
      schedules.stop();
      await app.close();
      db?.close();
      db = undefined;
      bootstrap = undefined;
    },
  };
}
