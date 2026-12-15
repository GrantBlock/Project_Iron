// SPDX-License-Identifier: AGPL-3.0-only
// NT12 schedule store (SPEC 2.8, 3.2 Schedules; TEST-CONTRACT NT12): run agents, schedules, server-side occurrences,
// runs built from an idempotent (runId, seq) event ledger, logs with tail, conflicts, retention.
// Occurrence expansion and the 5 conflict rules are Burst's pure B03/B09 modules, imported read-only by relative path (A).
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { HttpError, type Clock } from "../identity";
import type { PublishInput } from "../events";
import { expandOccurrences } from "../../../../burst/app/src/model/occurrences";
import { detectConflicts } from "../../../../burst/app/src/model/conflicts";

/** Retention (SPEC 2.8, O12): 90 days of runs, 30 days of full logs. */
export const RUN_RETENTION_MS = 90 * 86_400_000;
export const LOG_RETENTION_MS = 30 * 86_400_000;
const MAINTENANCE_MS = 3_600_000;
/** NT12 r2 B1 (A): GET /occurrences window and size caps. */
export const MAX_RANGE_MS = 62 * 86_400_000;
export const MAX_OCCURRENCES = 5000;
/** NT12 r2 N3 (A): at most this many log lines per call. */
export const MAX_TAIL = 2000;

const STATUSES = ["planned", "queued", "running", "succeeded", "failed", "cancelled", "skipped", "missed", "parked"] as const;
const TYPES = ["started", "queued", "status", "log", "heartbeat", "output", "ended"] as const;
const CREATING = new Set(["started", "queued"]);
const DEFAULT_STATUS: Record<string, string> = { started: "running", queued: "queued", ended: "succeeded" };
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/;
const DATE = /^\d{4}-\d{2}-\d{2}(T[0-9:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

const unauthorized = () => new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
const forbidden = () => new HttpError(403, "forbidden", "This device lacks the scope or role for this call");
const badRequest = (m: string) => new HttpError(400, "bad_request", m);
const runNotFound = () => new HttpError(404, "not_found", "Run not found");

const eventBody = z.object({
  runId: z.string().min(1).max(200),
  seq: z.number().int().nonnegative(),
  ts: z.string().regex(ISO),
  type: z.enum(TYPES),
  payload: z.record(z.unknown()).optional(),
});
const statusField = z.enum(STATUSES).optional();

type Json = Record<string, any>;
interface EventRow { run_id: string; seq: number; ts: string; type: string; payload: string }

export interface SchedulesDeps {
  db: () => DatabaseSync;
  clock: Clock;
  publish: (e: PublishInput) => unknown;
}

export function migrateSchedules(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS run_agents (id TEXT PRIMARY KEY, ord INTEGER NOT NULL, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS schedules (id TEXT PRIMARY KEY, ord INTEGER NOT NULL, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY, body TEXT NOT NULL, start_ms INTEGER, end_ms INTEGER, status TEXT NOT NULL,
      agent_id TEXT NOT NULL, device_id TEXT NOT NULL, updated_ms INTEGER NOT NULL, owner_user_id TEXT);
    CREATE TABLE IF NOT EXISTS run_events (
      run_id TEXT NOT NULL, seq INTEGER NOT NULL, ts TEXT NOT NULL, ts_ms INTEGER NOT NULL, type TEXT NOT NULL,
      payload TEXT NOT NULL, pruned INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (run_id, seq));
  `);
  // r2 N5: runs made before the owner column existed.
  const cols = db.prepare("PRAGMA table_info(runs)").all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === "owner_user_id")) db.exec("ALTER TABLE runs ADD COLUMN owner_user_id TEXT");
}

const isoMs = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
const str = (v: unknown) => (typeof v === "string" && v.length > 0 ? v : undefined);

/** A run is a fold of its ledger in seq order: the highest-seq status wins, whatever the arrival order. */
function build(id: string, rows: EventRow[]): Json {
  const f: Json = {};
  let status = "queued";
  let startedAt: string | undefined, endedAt: string | undefined;
  const links: Json = {};
  const outputs: Json[] = [];
  for (const r of rows) {
    const p = JSON.parse(r.payload) as Json;
    for (const k of ["scheduleId", "agentId", "deviceId", "account", "plannedStart", "sessionRef", "trigger", "summary"]) {
      if (str(p[k])) f[k] = p[k];
    }
    if (Number.isInteger(p.exitCode)) f.exitCode = p.exitCode;
    if (p.links && typeof p.links === "object") for (const [k, v] of Object.entries(p.links)) if (str(v)) links[k] = v;
    if (r.type in DEFAULT_STATUS || r.type === "status") {
      const s = str(p.status) ?? DEFAULT_STATUS[r.type];
      if (s) status = s;
    }
    if (r.type === "started") startedAt ??= r.ts;
    if (r.type === "ended") endedAt = r.ts;
    if (r.type === "output") {
      outputs.push({ joltPath: p.joltPath, scope: p.scope === "local" ? "local" : "shared", kind: p.kind, bytes: p.bytes, sha256: p.sha256 });
    }
  }
  // An output payload's scope is the output's, not the run's.
  const runScope = rows.filter((r) => r.type !== "output").map((r) => JSON.parse(r.payload).scope).filter(str).pop();
  const run: Json = { id };
  if (f.scheduleId) run.scheduleId = f.scheduleId;
  run.agentId = f.agentId;
  run.deviceId = f.deviceId;
  if (f.account) run.account = f.account;
  run.status = status;
  run.trigger = ["schedule", "manual", "retry", "wake"].includes(f.trigger) ? f.trigger : "manual";
  if (f.plannedStart && ISO.test(f.plannedStart)) run.plannedStart = f.plannedStart;
  if (startedAt) run.startedAt = startedAt;
  if (endedAt) run.endedAt = endedAt;
  if (startedAt && endedAt) run.durationMs = Math.max(0, Date.parse(endedAt) - Date.parse(startedAt));
  if (f.exitCode !== undefined) run.exitCode = f.exitCode;
  if (f.summary) run.summary = f.summary;
  run.logRef = `/api/v1/runs/${encodeURIComponent(id)}/log`;
  run.outputs = outputs;
  if (f.sessionRef) run.sessionRef = f.sessionRef;
  if (Object.keys(links).length) run.links = links;
  run.scope = runScope === "local" ? "local" : "shared";
  return run;
}

export function createSchedules(deps: SchedulesDeps) {
  const db = () => deps.db();
  let timer: NodeJS.Timeout | undefined;

  function need(req: FastifyRequest) {
    const a = req.auth;
    if (!a) throw unauthorized();
    if (!a.scopes.includes("schedules")) throw forbidden();
    return a;
  }

  const list = (table: "run_agents" | "schedules") =>
    (db().prepare(`SELECT body FROM ${table} ORDER BY ord, id`).all() as Array<{ body: string }>).map((r) => JSON.parse(r.body) as Json);
  const allRuns = () =>
    (db().prepare("SELECT body FROM runs ORDER BY start_ms, id").all() as Array<{ body: string }>).map((r) => JSON.parse(r.body) as Json);
  const getRun = (id: string) => {
    const r = db().prepare("SELECT body FROM runs WHERE id = ?").get(id) as { body: string } | undefined;
    return r ? (JSON.parse(r.body) as Json) : undefined;
  };

  /** In-process seeding (`core.schedules.seed`): upserts run agents and schedules (Run 1 has no write API). */
  async function seed(input: { runAgents?: readonly object[]; schedules?: readonly object[] }) {
    const d = db();
    d.exec("BEGIN IMMEDIATE");
    try {
      const put = (table: string, items: readonly object[]) => {
        let ord = (d.prepare(`SELECT COALESCE(MAX(ord), 0) AS m FROM ${table}`).get() as { m: number }).m;
        for (const it of items) {
          const id = (it as Json).id;
          if (typeof id !== "string" || !id) throw new Error(`${table}: item without id`);
          d.prepare(`INSERT INTO ${table} (id, ord, body) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body`).run(id, ++ord, JSON.stringify(it));
        }
      };
      put("run_agents", input.runAgents ?? []);
      put("schedules", input.schedules ?? []);
      d.exec("COMMIT");
    } catch (err) {
      d.exec("ROLLBACK");
      throw err;
    }
  }

  const conflictsNow = () =>
    detectConflicts(allRuns() as any, { devices: [], agents: list("run_agents") as any, schedules: list("schedules") as any, now: isoMs(deps.clock.now()) });

  function publishAll(input: Omit<PublishInput, "userId">) {
    // Schedules are shared (A): every user's `runs` stream gets the event.
    const users = db().prepare("SELECT id FROM users").all() as Array<{ id: string }>;
    for (const u of users) deps.publish({ ...input, userId: u.id });
  }

  function ingest(req: FastifyRequest): { applied: boolean; created: boolean } {
    const auth = need(req);
    const parsed = eventBody.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid run event");
    const e = parsed.data;
    const payload: Json = { ...(e.payload ?? {}) };
    if (!statusField.safeParse(payload.status).success) throw badRequest("Unknown run status");
    if (e.type === "status" && payload.status === undefined) throw badRequest("A status event needs payload.status");
    const d = db();
    if (d.prepare("SELECT 1 FROM run_events WHERE run_id = ? AND seq = ?").get(e.runId, e.seq)) return { applied: false, created: false };
    const row = d.prepare("SELECT owner_user_id FROM runs WHERE id = ?").get(e.runId) as { owner_user_id: string | null } | undefined;
    // r2 N5 (A): only the user whose device started a run may append to it; to anyone else it does not exist.
    if (row && row.owner_user_id && row.owner_user_id !== auth.user.id) throw runNotFound();
    const exists = !!row;
    if (!exists) {
      if (!CREATING.has(e.type)) throw runNotFound();
      const agents = list("run_agents");
      if (payload.agentId === undefined) {
        // A hook run (A): the claude-code RunAgent whose defaultDeviceId is the posting device.
        const a = agents.find((x) => x.kind === "claude-code" && x.defaultDeviceId === auth.device.id && x.enabled !== false);
        if (!a) throw new HttpError(422, "unprocessable", "No run agent for this device");
        payload.agentId = a.id;
        payload.deviceId ??= auth.device.id;
        payload.sessionRef ??= e.runId;
        payload.trigger ??= "manual";
      } else {
        if (typeof payload.agentId !== "string" || !agents.some((x) => x.id === payload.agentId)) throw new HttpError(422, "unprocessable", "Unknown run agent");
        if (!str(payload.deviceId)) throw badRequest("A new run needs payload.deviceId");
      }
    }
    const before = new Map(conflictsNow().map((c) => [c.id, JSON.stringify(c)]));
    const now = deps.clock.now();
    d.exec("BEGIN IMMEDIATE");
    let run: Json;
    try {
      d.prepare("INSERT INTO run_events (run_id, seq, ts, ts_ms, type, payload) VALUES (?, ?, ?, ?, ?, ?)")
        .run(e.runId, e.seq, e.ts, Date.parse(e.ts), e.type, JSON.stringify(payload));
      const rows = d.prepare("SELECT run_id, seq, ts, type, payload FROM run_events WHERE run_id = ? ORDER BY seq").all(e.runId) as unknown as EventRow[];
      run = build(e.runId, rows);
      const start = run.startedAt ?? run.plannedStart;
      d.prepare(`INSERT INTO runs (id, body, start_ms, end_ms, status, agent_id, device_id, updated_ms, owner_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET body = excluded.body, start_ms = excluded.start_ms, end_ms = excluded.end_ms, status = excluded.status,
        agent_id = excluded.agent_id, device_id = excluded.device_id, updated_ms = excluded.updated_ms`)
        .run(e.runId, JSON.stringify(run), start ? Date.parse(start) : null, run.endedAt ? Date.parse(run.endedAt) : null, run.status, run.agentId, run.deviceId, now, auth.user.id);
      d.exec("COMMIT");
    } catch (err) {
      d.exec("ROLLBACK");
      throw err;
    }
    publishAll({ topic: "runs", type: "run.updated", subject: { kind: "run", id: e.runId }, payload: { run } });
    // New or changed conflicts. Overrun depends on the clock, not on events, so it is read on GET /conflicts only (A).
    for (const c of conflictsNow()) {
      if (c.kind === "overrun" || before.get(c.id) === JSON.stringify(c)) continue;
      publishAll({ topic: "runs", type: "conflict.updated", subject: { kind: "conflict", id: c.id }, payload: { conflict: c } });
    }
    return { applied: true, created: !exists };
  }

  function parseDate(v: unknown, name: string): number | undefined {
    if (v === undefined) return undefined;
    if (typeof v !== "string" || !DATE.test(v) || Number.isNaN(Date.parse(v))) throw badRequest(`Bad ${name}`);
    return Date.parse(v);
  }

  /** Retention by the injected clock. Running and queued runs are kept (A). */
  async function maintenance() {
    const now = deps.clock.now();
    const d = db();
    const old = d.prepare("SELECT id FROM runs WHERE status NOT IN ('running', 'queued', 'planned') AND COALESCE(end_ms, start_ms) < ?")
      .all(now - RUN_RETENTION_MS) as Array<{ id: string }>;
    for (const r of old) {
      d.prepare("DELETE FROM run_events WHERE run_id = ?").run(r.id);
      d.prepare("DELETE FROM runs WHERE id = ?").run(r.id);
    }
    // Pruned log lines keep their ledger row, so a replay is still not applied.
    const logs = d.prepare("UPDATE run_events SET payload = '{}', pruned = 1 WHERE type = 'log' AND pruned = 0 AND ts_ms < ?").run(now - LOG_RETENTION_MS);
    return { runsDeleted: old.length, logLinesDeleted: Number(logs.changes) };
  }

  function register(app: FastifyInstance) {
    app.get("/api/v1/run-agents", async (req) => { need(req); return { items: list("run_agents"), nextCursor: null }; });
    app.get("/api/v1/schedules", async (req) => { need(req); return { items: list("schedules"), nextCursor: null }; });
    app.get<{ Params: { id: string } }>("/api/v1/schedules/:id", async (req) => {
      need(req);
      const r = db().prepare("SELECT body FROM schedules WHERE id = ?").get(req.params.id) as { body: string } | undefined;
      if (!r) throw new HttpError(404, "not_found", "Schedule not found");
      return JSON.parse(r.body);
    });
    app.get<{ Querystring: Record<string, string | undefined> }>("/api/v1/occurrences", async (req) => {
      need(req);
      const q = req.query;
      if (q.from === undefined || q.to === undefined) throw badRequest("from and to are required");
      const from = parseDate(q.from, "from")!, to = parseDate(q.to, "to")!;
      if (to - from > MAX_RANGE_MS) throw new HttpError(400, "range_too_large", "from..to may span at most 62 days");
      const scheds = list("schedules").filter((s) => !s.paused && s.type !== "manual" && (!q.agent || s.agentId === q.agent) && (!q.device || s.deviceId === q.device));
      const occ: Array<{ plannedStart: string; scheduleId: string }> = [];
      for (const s of scheds) {
        let one;
        // r2 N1: a malformed seeded rule is skipped, never a 500 (A).
        try { one = expandOccurrences([s] as any, { from: q.from, to: q.to }); } catch { continue; }
        occ.push(...one);
        if (occ.length > MAX_OCCURRENCES) throw new HttpError(400, "too_many", "More than 5000 occurrences in range; narrow from..to");
      }
      occ.sort((a, b) => Date.parse(a.plannedStart) - Date.parse(b.plannedStart) || a.scheduleId.localeCompare(b.scheduleId));
      return { items: occ, nextCursor: null };
    });
    app.get<{ Querystring: Record<string, string | undefined> }>("/api/v1/runs", async (req) => {
      need(req);
      const q = req.query;
      const from = parseDate(q.from, "from"), to = parseDate(q.to, "to"), since = parseDate(q.since, "since");
      if (q.status !== undefined && !(STATUSES as readonly string[]).includes(q.status)) throw badRequest("Unknown status");
      const where: string[] = [], args: Array<string | number> = [];
      if (q.agent) { where.push("agent_id = ?"); args.push(q.agent); }
      if (q.device) { where.push("device_id = ?"); args.push(q.device); }
      if (q.status) { where.push("status = ?"); args.push(q.status); }
      if (from !== undefined) { where.push("start_ms >= ?"); args.push(from); }
      if (to !== undefined) { where.push("start_ms < ?"); args.push(to); }
      if (since !== undefined) { where.push("updated_ms >= ?"); args.push(since); }
      const rows = db().prepare(`SELECT body FROM runs ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY start_ms, id`).all(...args) as Array<{ body: string }>;
      return { items: rows.map((r) => JSON.parse(r.body)), nextCursor: null };
    });
    app.get<{ Params: { id: string } }>("/api/v1/runs/:id", async (req) => {
      need(req);
      const r = getRun(req.params.id);
      if (!r) throw runNotFound();
      return r;
    });
    app.get<{ Params: { id: string }; Querystring: { tail?: string } }>("/api/v1/runs/:id/log", async (req, reply) => {
      need(req);
      const tail = req.query.tail;
      if (tail !== undefined && !/^[1-9]\d{0,6}$/.test(tail)) throw badRequest("tail must be a positive integer");
      if (!getRun(req.params.id)) throw runNotFound();
      const n = Math.min(tail === undefined ? MAX_TAIL : Number(tail), MAX_TAIL);
      const rows = db().prepare("SELECT payload FROM run_events WHERE run_id = ? AND type = 'log' AND pruned = 0 ORDER BY seq DESC LIMIT ?").all(req.params.id, n) as Array<{ payload: string }>;
      const lines = rows.reverse().map((r) => JSON.parse(r.payload).line).filter((l): l is string => typeof l === "string");
      return reply.type("text/plain; charset=utf-8").send(lines.map((l) => l + "\n").join(""));
    });
    app.post("/api/v1/run-events", async (req, reply) => {
      const r = ingest(req);
      return reply.code(r.created ? 201 : 200).send({ applied: r.applied });
    });
    app.get<{ Querystring: Record<string, string | undefined> }>("/api/v1/conflicts", async (req) => {
      need(req);
      const from = parseDate(req.query.from, "from"), to = parseDate(req.query.to, "to");
      const items = conflictsNow().filter((c) => (to === undefined || Date.parse(c.window.start) < to) && (from === undefined || Date.parse(c.window.end) > from));
      return { items, nextCursor: null };
    });
  }

  return {
    seed, register, maintenance,
    start() { timer = setInterval(() => { maintenance().catch(() => { /* retried next tick */ }); }, MAINTENANCE_MS); timer.unref(); },
    stop() { if (timer) clearInterval(timer); timer = undefined; },
  };
}
