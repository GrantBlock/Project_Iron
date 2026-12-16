// SPDX-License-Identifier: AGPL-3.0-only
import Fastify, { type FastifyInstance } from "fastify";
import { mkdirSync } from "node:fs";
import { createServer as createNetServer, type Server as NetServer, type Socket } from "node:net";
import { createServer as createTlsServer, type Server as TlsServer } from "node:tls";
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
import { createRemoteModule, migratePorts } from "./remote/index";
import type { WebsockifyAdapter } from "./remote/websockify";
import type { PortsAdapter } from "./remote/ports";
import { createSessions, ensureSessionTables } from "./sessions/store";
import { createSchedules, migrateSchedules } from "./schedules/store";
import { registerDav } from "./schedules/dav";
import { assertNotWildcard, registerHostGuard, fastifyLogger, BODY_LIMIT, type LoggerOption } from "./security";
import { assertAiEndpoint } from "./egress";
import { createFirstRun } from "./firstRun";
import { ensureSpeechToken, SPEECH_DEVICE } from "./speechToken";
import { registerVoiceIssues } from "./voice/issuesRoute";
import { noopSpeech, type SpeechAdapter } from "./adapters/speech";
import { createSpeech } from "./voice/speech";
import { createTranscribe } from "./voice/transcribe";
import { createVoiceSessions, ensureVoiceTables } from "./voice/sessions";
import { createTlsManager, type TlsManager, type TlsOptions } from "./tls/ca";

export interface CoreOptions {
  dataDir: string;
  host?: string;
  port?: number;
  /** Test-only routes under /__netting. Refused unless host is loopback. */
  testHook?: boolean;
  /** With testHook: create an admin user and bootstrap device; GET /__netting/bootstrap returns its token. */
  bootstrapAdmin?: boolean;
  adapters?: { headscale?: HeadscaleAdapter; ai?: AiAdapter; secrets?: SecretsAdapter; disk?: DiskAdapter; websockify?: WebsockifyAdapter; ports?: PortsAdapter; speech?: SpeechAdapter };
  /** V1: speech status timeout in ms (default 2000, A); slower means "down". */
  speechTimeoutMs?: number;
  /** V2: how often core polls a speech job, in ms (default 1000). */
  speechPollMs?: number;
  /** V2 r2: largest audio file core sends to the speech service, in bytes (default 500 MB, A). */
  speechMaxBytes?: number;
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
  /** NT11: public host for `<id>.ports.<publicHost>` (placeholder [netting-host]). */
  publicHost?: string;
  /** NT11: ticker for idle stop and port probes (default 1000 ms). */
  tickMs?: number;
  /** NT11 r2 test-only: exact hosts the remote/ports target check also accepts (ignored unless testHook). */
  testAllowTargets?: string[];
  /** Host header names served (no port; exact, case-insensitive). Anything else is 421. Default: host plus localhost (A). */
  allowedHosts?: string[];
  /** Fastify logger (default off). Authorization is redacted; bodies and query strings are never logged. */
  logger?: LoggerOption;
  /** NA12 (A): hosts outbound adapters may call. `loadConfig` always sets it (default-deny); when set, an AI `endpoint` outside it is refused (`local`: loopback or 100.64.0.0/10 only). */
  egressAllowlist?: string[];
  /** D5 first-run page: GET /setup to loopback peers only (default false). */
  firstRun?: boolean;
  /** First-run completion marker (default /var/lib/netting/setup-done). */
  setupMarkerPath?: string;
  /** NR2: where completeSetup writes the speech service's `ai` token (0600). Unset: no token is issued. */
  speechTokenPath?: string;
  /** NR9: core's private CA (ca.key from LoadCredential) and the names on the host certificate. Needed for `tls` binds. */
  tls?: TlsOptions;
}

/** NR9: one listener. `tls: true` serves HTTPS from the Netting CA; without it, plain HTTP and loopback only. */
export interface BindSpec { host: string; port: number; tls?: boolean }
export interface BoundAddress { host: string; port: number; tls: boolean; url: string }

export interface Core {
  app: FastifyInstance;
  listen(): Promise<{ url: string }>;
  /** NR9: listens on every bind; all feed the one Fastify instance. A plain non-loopback bind, or a tls bind without `tls` options, throws. */
  listenBinds(binds: BindSpec[]): Promise<BoundAddress[]>;
  close(): Promise<void>;
  /** In-process publisher for the event feed (SPEC 3.2). */
  events: { publish(e: PublishInput): FeedEvent; openStreams(): number };
  /** NT06: purges expired Trash with the injected clock (an hourly timer calls it too). */
  maintenance: { run(): Promise<unknown> };
  /** NT12: in-process seeding of run agents and schedules. */
  schedules: { seed(input: { runAgents?: readonly object[]; schedules?: readonly object[] }): Promise<void> };
  /** NT15: brute-force map size (bounded). */
  stats(): { bruteForceEntries: number };
  /** Ends first-run: issues the speech token (when speechTokenPath is set; needs an admin user), then writes the setup marker; /setup is 404 from then on. */
  completeSetup(): Promise<void>;
}

export function isLoopback(host: string): boolean {
  return host === "localhost" || host === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

export function createCore(opts: CoreOptions): Core {
  const host = opts.host ?? "127.0.0.1";
  const port = opts.port ?? 0;
  assertNotWildcard(host);
  if (opts.testHook === true && !isLoopback(host)) {
    throw new Error("testHook is only allowed when core binds a loopback address");
  }
  const clock: Clock = opts.clock ?? { now: () => Date.now() };
  const started = Date.now();
  const app = Fastify({ logger: fastifyLogger(opts.logger), bodyLimit: BODY_LIMIT, trustProxy: false });
  registerHostGuard(app, [
    ...(opts.allowedHosts ?? [host, "localhost", ...(isLoopback(host) && host !== "127.0.0.1" ? ["127.0.0.1"] : [])]),
    ...(opts.tls ? [opts.tls.hostName] : []), // NR9: the name on the host certificate is always served
  ]);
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
    onRevoke: (deviceId) => { events.closeDevice(deviceId); devices.closeDevice(deviceId); remote.onRevoke(deviceId); },
  });
  identity.register(app);
  const aiRouter = createAiRouter({ db: getDb, clock, ai: opts.adapters?.ai ?? noopAi(), secrets: opts.adapters?.secrets ?? memorySecrets(), log: opts.aiLog ?? (() => {}),
    ...(opts.egressAllowlist ? { checkEndpoint: (kind: string, u: string) => assertAiEndpoint(kind, u, opts.egressAllowlist!) } : {}) });
  aiRouter.register(app, { testHook: opts.testHook === true });
  events.register(app);
  const firstRun = createFirstRun({
    enabled: opts.firstRun === true, markerPath: opts.setupMarkerPath,
    hasAdmin: () => identity.hasAdmin(), onComplete: () => completeSetup(),
    createAdmin: (body) => identity.createFirstAdmin(body),
    reissueAdminCode: () => identity.reissueFirstAdminCode(),
  });
  firstRun.register(app);
  devices.register(app);
  const files = createFiles({
    db: getDb, clock, dataDir: opts.dataDir, disk: opts.adapters?.disk ?? localDisk(opts.dataDir),
    quotaBytes: opts.defaultQuotaBytes, publish: (e) => events.publish(e),
  });
  files.register(app);
  const sessionStore = createSessions({ db: getDb, clock, publish: (e) => events.publish(e), ai: aiRouter });
  sessionStore.register(app);
  registerVoiceIssues(app, { files, ai: aiRouter });
  createClips({ db: getDb, clock, publish: (e) => events.publish(e), relay: (d, n, a) => devices.relay(d, n, a) }).register(app);
  const schedules = createSchedules({ db: getDb, clock, publish: (e) => events.publish(e) });
  schedules.register(app);
  registerDav(app, { radicaleUrl: opts.radicaleUrl, authenticate: (req) => identity.authenticate(req) });
  const remote = createRemoteModule({
    db: getDb, clock, publish: (e) => events.publish(e), relay: (d, n, a) => devices.relay(d, n, a),
    websockify: opts.adapters?.websockify, ports: opts.adapters?.ports, publicHost: opts.publicHost, tickMs: opts.tickMs,
    testHook: opts.testHook === true, testAllowTargets: opts.testAllowTargets,
  });
  remote.register(app);
  const speech = opts.adapters?.speech ?? noopSpeech();
  createSpeech({ speech, timeoutMs: opts.speechTimeoutMs }).register(app);
  const transcribe = createTranscribe({ speech, files, publish: (e) => events.publish(e), pollMs: opts.speechPollMs, maxBytes: opts.speechMaxBytes });
  transcribe.register(app);
  createVoiceSessions({ speech, files, ai: aiRouter, clock, records: sessionStore.voice, db: getDb }).register(app);
  app.addHook("preClose", async () => events.closeAll());
  let bootstrap: { userId: string; token: string } | undefined;
  let listening: Promise<{ url: string }> | undefined;
  let opened = false;
  // NR9: TLS from the Netting CA. The leaf is swapped on every tls listener by setSecureContext (no restart).
  const tls: TlsManager | undefined = opts.tls
    ? createTlsManager({ ...opts.tls, dataDir: opts.dataDir, clock, log: (m) => app.log.info(m) })
    : undefined;
  const binds: Array<NetServer | TlsServer> = [];
  const sockets = new Set<Socket>();
  let renewTimer: NodeJS.Timeout | undefined;
  tls?.onRenew((ctx) => { for (const s of binds) if ("setSecureContext" in s) s.setSecureContext(ctx); });
  /** Opens the database and the modules once (shared by listen and listenBinds). */
  function open(): void {
    if (opened) return;
    mkdirSync(opts.dataDir, { recursive: true });
    db = openDb(join(opts.dataDir, "netting.db"));
    migrate(db);
    migrateDevices(db);
    migrateClips(db);
    migratePorts(db);
    ensureAiTables(db);
    ensureSessionTables(db);
    ensureVoiceTables(db);
    migrateSchedules(db);
    files.start();
    schedules.start();
    if (opts.testHook === true && opts.bootstrapAdmin === true) bootstrap = identity.bootstrap();
    opened = true;
  }
  async function start(): Promise<{ url: string }> {
    open();
    await app.listen({ host, port });
    const addr = app.server.address();
    const actualPort = typeof addr === "object" && addr ? addr.port : port;
    const urlHost = host.includes(":") ? `[${host}]` : host;
    return { url: `http://${urlHost}:${actualPort}` };
  }
  /** NR2: speech token (needs an admin), then the setup marker. Also reached by POST /setup/complete (NR2 r2). */
  async function completeSetup(): Promise<void> {
    if (opts.speechTokenPath) {
      if (!identity.hasAdmin()) throw new Error("setup needs an admin user before the speech token can be issued");
      ensureSpeechToken(opts.speechTokenPath, () => identity.issueServiceDevice(SPEECH_DEVICE, ["ai"]));
    }
    await firstRun.complete();
  }

  // NR9: the root's public certificate, for the Agent installer and the phone profile. Public, any bind.
  app.get("/ca.crt", async (_req, reply) => {
    const pem = tls?.rootPem();
    if (!pem) return reply.code(404).send({ code: "not_found", message: "This core has no CA" });
    return reply.header("content-type", "application/x-pem-file").header("x-content-type-options", "nosniff").send(pem);
  });

  async function listenBinds(specs: BindSpec[]): Promise<BoundAddress[]> {
    for (const b of specs) {
      assertNotWildcard(b.host);
      if (b.tls === true && !tls) throw new Error(`tls bind ${b.host}:${b.port} needs the Netting CA (CoreOptions.tls / NETTING_TLS_HOSTNAME)`);
      if (b.tls !== true && !isLoopback(b.host)) throw new Error(`refusing plain HTTP on ${b.host}: plain binds are loopback only; mark it tls`);
      if (opts.testHook === true && !isLoopback(b.host)) throw new Error("testHook is only allowed when every bind is loopback");
    }
    if (tls && specs.some((b) => b.tls === true)) tls.load(); // throws naming ca.key before anything listens
    open();
    await app.ready();
    if (tls && !renewTimer) { renewTimer = setInterval(() => { tls.renewIfDue(); }, 3_600_000); renewTimer.unref(); } // (A) hourly check
    const out: BoundAddress[] = [];
    for (const b of specs) {
      const isTls = b.tls === true;
      const srv: NetServer | TlsServer = isTls
        ? createTlsServer({ ...tls!.context(), minVersion: "TLSv1.2", ALPNProtocols: ["http/1.1"] }, (sock) => { app.server.emit("connection", sock); })
        : createNetServer((sock) => { app.server.emit("connection", sock); });
      srv.on("connection", (sock: Socket) => { sockets.add(sock); sock.once("close", () => sockets.delete(sock)); });
      if (isTls) srv.on("tlsClientError", () => {}); // plain HTTP or a bad handshake: the socket is dropped, nothing served
      await new Promise<void>((resolve, reject) => { srv.once("error", reject); srv.listen(b.port, b.host, () => { srv.off("error", reject); resolve(); }); });
      binds.push(srv);
      const addr = srv.address();
      const actual = typeof addr === "object" && addr ? addr.port : b.port;
      out.push({ host: b.host, port: actual, tls: isTls, url: `${isTls ? "https" : "http"}://${b.host.includes(":") ? `[${b.host}]` : b.host}:${actual}` });
    }
    return out;
  }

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
    maintenance: { async run() { await files.maintenance.run(); const tlsRenewed = tls?.renewIfDue() ?? false; return { schedules: await schedules.maintenance(), tlsRenewed }; } },
    schedules: { seed: (i) => schedules.seed(i) },
    stats: () => ({ bruteForceEntries: identity.bruteForceEntries() }),
    completeSetup,
    // NR8: a second listen() while listening returns the same URL instead of failing (the tests and callers that need the
    // URL after boot ask again). A failed listen is not cached, so it can be retried.
    listen() {
      listening ??= start().catch((e) => { listening = undefined; throw e; });
      return listening;
    },
    listenBinds,
    async close() {
      listening = undefined;
      if (renewTimer) { clearInterval(renewTimer); renewTimer = undefined; }
      for (const s of binds.splice(0)) s.close();
      transcribe.stop();
      files.stop();
      schedules.stop();
      await app.close();
      for (const s of sockets) s.destroy();
      sockets.clear();
      db?.close();
      db = undefined;
      bootstrap = undefined;
      opened = false;
    },
  };
}
