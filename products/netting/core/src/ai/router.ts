// SPDX-License-Identifier: AGPL-3.0-only
// NT09 AI router (SPEC 2.6): action list, per-user service config (key only in the secrets adapter), Test,
// POST /ai/run streaming plain text, queue of 2 per user, request log with ids/timing/token counts and never bodies.
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { AiServiceConfig } from "@netting/api";
import { HttpError, type Clock } from "../identity";
import type { AiAdapter, AiKind, AiUsage, SecretsAdapter } from "./adapters";
import { KeyedLimiter } from "./queue";

/** SPEC 2.6: exactly these. A new action needs Grant's approval and a line in SPEC. */
export const AI_ACTIONS = [
  "frag.ask", "distill.summarize", "distill.extract-actions", "distill.condense-frag",
  "distill.suggest-title-tags", "distill.selection", "voice.extract-issues", "voice.turn",
] as const;
/** V7 (A) Draft (not yet approved by Grant): in-process only, not listed or callable through /ai; SPEC 2.6 line pending. */
export const CORE_AI_ACTIONS = ["voice.summary"] as const;
export const AI_QUEUE_PER_USER = 2;

export interface AiLogEntry {
  id: string; userId: string; deviceId: string; app: string; action: string; service: string;
  startedAt: string; endedAt: string; tokensIn?: number; tokensOut?: number; status: "ok" | "error";
}

export interface AiDeps {
  db: () => DatabaseSync;
  clock: Clock;
  ai: AiAdapter;
  secrets: SecretsAdapter;
  log: (e: AiLogEntry) => void;
  /** NA12 egress guard for a configured endpoint (throws EgressBlockedError). Absent: not checked (A). */
  checkEndpoint?: (kind: string, url: string) => void;
}

const configBody = AiServiceConfig.omit({ credentialRef: true }).extend({
  apiKey: AiServiceConfig.shape.model.optional(), // non-empty string when present
});

interface ConfigRow { user_id: string; kind: AiKind; model: string; endpoint: string | null; credential_ref: string }
interface ReqRow {
  id: string; user_id: string; device_id: string; app: string; action: string; service: string;
  started_at: string; ended_at: string; tokens_in: number | null; tokens_out: number | null; status: "ok" | "error";
}

const notConfigured = () => new HttpError(409, "ai_not_configured", "No AI service is configured for this user");
const bad = (m: string) => new HttpError(400, "bad_request", m);

export function ensureAiTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_configs (
      user_id TEXT PRIMARY KEY REFERENCES users(id), kind TEXT NOT NULL, model TEXT NOT NULL,
      endpoint TEXT, credential_ref TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ai_requests (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, device_id TEXT NOT NULL, app TEXT NOT NULL, action TEXT NOT NULL,
      service TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT NOT NULL, tokens_in INTEGER, tokens_out INTEGER,
      status TEXT NOT NULL);
  `);
}

const toEntry = (r: ReqRow): AiLogEntry => ({
  id: r.id, userId: r.user_id, deviceId: r.device_id, app: r.app, action: r.action, service: r.service,
  startedAt: r.started_at, endedAt: r.ended_at,
  ...(r.tokens_in != null ? { tokensIn: r.tokens_in } : {}), ...(r.tokens_out != null ? { tokensOut: r.tokens_out } : {}),
  status: r.status,
});

export function createAiRouter(deps: AiDeps) {
  const limiter = new KeyedLimiter(AI_QUEUE_PER_USER);
  const iso = () => new Date(deps.clock.now()).toISOString();
  // Wall clock for request timing (the identity clock may be frozen in tests).
  const wall = () => new Date().toISOString();

  function need(req: FastifyRequest) {
    const a = req.auth;
    if (!a) throw new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
    if (!a.scopes.includes("ai")) throw new HttpError(403, "forbidden", "This device lacks the scope or role for this call");
    return a;
  }
  const getConfig = (userId: string) =>
    deps.db().prepare("SELECT * FROM ai_configs WHERE user_id = ?").get(userId) as ConfigRow | undefined;
  const configJson = (c: ConfigRow) => ({ kind: c.kind, model: c.model, ...(c.endpoint != null ? { endpoint: c.endpoint } : {}), credentialRef: c.credential_ref });

  function record(e: AiLogEntry) {
    deps.db().prepare(`INSERT INTO ai_requests (id, user_id, device_id, app, action, service, started_at, ended_at, tokens_in, tokens_out, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(e.id, e.userId, e.deviceId, e.app, e.action, e.service, e.startedAt, e.endedAt,
      e.tokensIn ?? null, e.tokensOut ?? null, e.status);
    try { deps.log(e); } catch { /* a broken log sink never fails a request */ }
  }

  const guardEndpoint = (kind: string, endpoint: string | null | undefined) => {
    if (endpoint == null || !deps.checkEndpoint) return;
    try { deps.checkEndpoint(kind, endpoint); } catch { throw new HttpError(400, "egress_denied", "The endpoint host is not on the egress allowlist"); }
  };

  function register(app: FastifyInstance, o: { testHook: boolean }) {
    app.get("/api/v1/ai/actions", async (req) => {
      need(req);
      return { items: AI_ACTIONS.map((action) => ({ action })), nextCursor: null };
    });

    app.get("/api/v1/ai/config", async (req, reply) => {
      const a = need(req);
      const c = getConfig(a.user.id);
      if (!c) return reply.code(404).send({ code: "ai_not_configured", message: "No AI service is configured for this user" });
      return configJson(c);
    });

    app.put("/api/v1/ai/config", async (req) => {
      const a = need(req);
      const p = configBody.safeParse(req.body);
      if (!p.success) throw bad("Invalid AI service config");
      const b = p.data;
      guardEndpoint(b.kind, b.endpoint);
      const prev = getConfig(a.user.id);
      const ref = prev?.credential_ref ?? `ai-key-${randomUUID()}`;
      if (b.apiKey !== undefined) await deps.secrets.put(ref, b.apiKey);
      deps.db().prepare(`INSERT INTO ai_configs (user_id, kind, model, endpoint, credential_ref, updated_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET kind = excluded.kind, model = excluded.model, endpoint = excluded.endpoint,
        credential_ref = excluded.credential_ref, updated_at = excluded.updated_at`)
        .run(a.user.id, b.kind, b.model, b.endpoint ?? null, ref, iso());
      return configJson(getConfig(a.user.id)!);
    });

    app.post("/api/v1/ai/config/test", async (req) => {
      const a = need(req);
      const c = getConfig(a.user.id);
      if (!c) throw notConfigured();
      guardEndpoint(c.kind, c.endpoint);
      const apiKey = (await deps.secrets.get(c.credential_ref)) ?? "";
      try {
        const r = await deps.ai.test({ kind: c.kind, model: c.model, ...(c.endpoint != null ? { endpoint: c.endpoint } : {}), apiKey });
        return { ok: r.ok === true, ...(typeof r.message === "string" ? { message: r.message } : {}) };
      } catch {
        return { ok: false, message: "The AI service test failed" };
      }
    });

    app.post("/api/v1/ai/run", async (req, reply) => {
      const a = need(req);
      const body = (req.body ?? {}) as { action?: unknown; input?: unknown; app?: unknown };
      if (typeof body.action !== "string" || !(AI_ACTIONS as readonly string[]).includes(body.action)) throw bad("Unknown or missing action");
      if (body.app !== undefined && (typeof body.app !== "string" || body.app.length === 0 || body.app.length > 64)) throw bad("Invalid app");
      const action = body.action;
      const c = getConfig(a.user.id);
      if (!c) throw notConfigured();
      guardEndpoint(c.kind, c.endpoint);
      const apiKey = (await deps.secrets.get(c.credential_ref)) ?? "";
      const id = randomUUID();
      const appName = (body.app as string | undefined) ?? action.split(".")[0];

      const release = await limiter.acquire(a.user.id);
      const startedAt = wall();
      const ctrl = new AbortController();
      let finished = false;
      const finish = (status: "ok" | "error", usage?: AiUsage) => {
        if (finished) return; finished = true;
        release();
        record({
          id, userId: a.user.id, deviceId: a.device.id, app: appName, action, service: c.kind, startedAt, endedAt: wall(),
          ...(usage && Number.isInteger(usage.tokensIn) ? { tokensIn: usage.tokensIn } : {}),
          ...(usage && Number.isInteger(usage.tokensOut) ? { tokensOut: usage.tokensOut } : {}),
          status,
        });
      };

      let stream: ReturnType<AiAdapter["run"]>;
      let it: AsyncIterator<string>;
      let first: IteratorResult<string>;
      try {
        stream = deps.ai.run({ kind: c.kind, model: c.model, ...(c.endpoint != null ? { endpoint: c.endpoint } : {}), apiKey, action, input: body.input, signal: ctrl.signal });
        it = stream[Symbol.asyncIterator]();
        first = await it.next(); // pull the first chunk so a failing service gets a clean 502
      } catch {
        finish("error");
        return reply.code(502).header("x-request-id", id).send({ code: "ai_service_error", message: "The AI service failed", requestId: id });
      }

      async function* body2() {
        let ok = false;
        try {
          let r = first;
          while (!r.done) { if (typeof r.value === "string" && r.value.length) yield r.value; r = await it.next(); }
          ok = true;
        } catch {
          // mid-stream failure: the body ends early; the log records the error (never its text)
        } finally {
          if (!ok) ctrl.abort();
          finish(ok ? "ok" : "error", ok ? stream.usage : undefined);
        }
      }
      const out = Readable.from(body2(), { objectMode: false });
      out.on("close", () => { if (!finished) { ctrl.abort(); finish("error"); } });
      return reply.code(200).header("content-type", "text/plain; charset=utf-8").header("x-request-id", id).send(out);
    });

    if (o.testHook) {
      app.get("/__netting/ai-requests", async () => {
        const rows = deps.db().prepare("SELECT * FROM ai_requests ORDER BY started_at, rowid").all() as unknown as ReqRow[];
        return { items: rows.map(toEntry) };
      });
    }
  }

  /**
   * NT08: in-process run for core features (Hoard's Frag messages). Uses the caller's own config, the same
   * per-user queue and the same request log. Returns undefined when the user has no AI service configured.
   */
  function hasConfig(userId: string) { return getConfig(userId) !== undefined; }
  async function* run(who: { userId: string; deviceId: string }, action: (typeof AI_ACTIONS)[number] | (typeof CORE_AI_ACTIONS)[number], input: unknown, appName: string): AsyncGenerator<string> {
    const c = getConfig(who.userId);
    if (!c) throw notConfigured();
    const apiKey = (await deps.secrets.get(c.credential_ref)) ?? "";
    const release = await limiter.acquire(who.userId);
    const id = randomUUID(), startedAt = wall(), ctrl = new AbortController();
    let ok = false, usage: AiUsage | undefined;
    try {
      const stream = deps.ai.run({ kind: c.kind, model: c.model, ...(c.endpoint != null ? { endpoint: c.endpoint } : {}), apiKey, action, input, signal: ctrl.signal });
      for await (const chunk of stream) if (typeof chunk === "string" && chunk.length) yield chunk;
      ok = true; usage = stream.usage;
    } finally {
      if (!ok) ctrl.abort();
      release();
      record({
        id, userId: who.userId, deviceId: who.deviceId, app: appName, action, service: c.kind, startedAt, endedAt: wall(),
        ...(usage && Number.isInteger(usage.tokensIn) ? { tokensIn: usage.tokensIn } : {}),
        ...(usage && Number.isInteger(usage.tokensOut) ? { tokensOut: usage.tokensOut } : {}),
        status: ok ? "ok" : "error",
      });
    }
  }

  return { register, run, hasConfig };
}
