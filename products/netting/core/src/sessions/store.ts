// SPDX-License-Identifier: AGPL-3.0-only
// NT08 session store (SPEC 2.3, 3.2 Sessions, 4 SessionRecord; LOCAL-SHARED 2, 4-8; TEST-CONTRACT NT08):
// shatter and frag sessions, strict If-Match PUT, per-field merge, append-only items, Hoard notes and messages.
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod/v4";
import { FragSessionBody, ShatterSessionBody, ShotFileName, SourceApp } from "@netting/api";
import { HttpError, type Clock, type Scope } from "../identity";
import type { PublishInput } from "../events";
import { FilesError } from "../files/store";

export const SESSION_KINDS = ["shatter", "frag"] as const; // client kinds; `voice` is core-created only (V7)
type Kind = (typeof SESSION_KINDS)[number] | "voice";
const ITEM_FIELDS = ["messages", "notes", "shots"] as const;
type ItemField = (typeof ITEM_FIELDS)[number];
const ITEM_FIELD: Record<string, ItemField> = { message: "messages", note: "notes", shot: "shots" };
const DEFAULT_LIMIT = 50, MAX_LIMIT = 200;
/** NT08 r2 (A): caps, 413 `body_too_large`. */
export const MAX_ITEM_TEXT_BYTES = 64 * 1024;
export const MAX_BODY_BYTES = 5 * 1024 * 1024;
const ROUTE_BODY_LIMIT = 6 * 1024 * 1024;
/** NT08 r2 (A): a merge `changedAt` more than this ahead of the server clock is clamped to now. */
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;

export interface SessionsAi {
  hasConfig(userId: string): boolean;
  run(who: { userId: string; deviceId: string }, action: "frag.ask", input: unknown, app: string): AsyncIterable<string>;
}
export interface SessionsDeps {
  db: () => DatabaseSync;
  clock: Clock;
  publish: (e: PublishInput) => void;
  ai: SessionsAi;
}

interface Row {
  id: string; user_id: string; kind: Kind; owner_app: string; scope: string; owner_device: string;
  shared_id: string | null; version: number; created_ms: number; modified_ms: number; body: string; times: string;
}
/** Per top-level field and per item (`messages:<id>`) change times in ms, for LOCAL-SHARED 7-8 merges. */
interface Times { f: Record<string, number>; i: Record<string, number> }
type Body = Record<string, unknown>;
type Item = { id: string; at: string } & Record<string, unknown>;

const bad = (message: string, code = "bad_request") => new FilesError(400, code, message);
const notFound = () => new FilesError(404, "not_found", "Session not found");
const iso = (ms: number) => new Date(ms).toISOString();
const IsoAt = z.iso.datetime({ offset: true });

const createBody = z.object({
  kind: z.string(),
  ownerApp: SourceApp,
  scope: z.string().optional(),
  sharedId: z.string().regex(/^shared-[0-9a-z]{1,64}$/).optional(),
  body: z.unknown(),
});
const ClientId = z.string().min(1).max(200).optional();
const itemBody = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("message"), id: ClientId, role: z.enum(["user", "assistant"]), text: z.string().min(1) }),
  z.strictObject({ type: z.literal("note"), id: ClientId, text: z.string().min(1) }),
  z.strictObject({ type: z.literal("shot"), id: ClientId, fileName: ShotFileName }),
]);
const textBody = z.object({ text: z.string().min(1) });

export function ensureSessionTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, kind TEXT NOT NULL,
      owner_app TEXT NOT NULL, scope TEXT NOT NULL, owner_device TEXT NOT NULL, shared_id TEXT, version INTEGER NOT NULL,
      created_ms INTEGER NOT NULL, modified_ms INTEGER NOT NULL, body TEXT NOT NULL, times TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS sessions_user_mod ON sessions (user_id, modified_ms DESC, seq DESC);
    CREATE TABLE IF NOT EXISTS session_idempotency (
      user_id TEXT NOT NULL, key TEXT NOT NULL, session_id TEXT NOT NULL, PRIMARY KEY (user_id, key));
  `);
}

export function createSessions(deps: SessionsDeps) {
  const db = deps.db;
  const now = () => deps.clock.now();

  function need(req: FastifyRequest, ...scopes: Scope[]) {
    const a = req.auth;
    if (!a) throw new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
    for (const s of scopes) if (!a.scopes.includes(s)) throw new HttpError(403, "forbidden", "This device lacks the scope or role for this call");
    return { userId: a.user.id, deviceId: a.device.id };
  }
  const load = (userId: string, id: string) => {
    const r = db().prepare("SELECT * FROM sessions WHERE id = ? AND user_id = ?").get(id, userId) as Row | undefined;
    if (!r) throw notFound();
    return r;
  };
  const toRecord = (r: Row) => ({
    id: r.id, kind: r.kind, ownerApp: r.owner_app, userId: r.user_id, scope: r.scope, ownerDevice: r.owner_device,
    ...(r.shared_id != null ? { sharedId: r.shared_id } : {}),
    version: r.version, createdAt: iso(r.created_ms), modifiedAt: iso(r.modified_ms), body: JSON.parse(r.body) as Body,
  });
  const tooLarge = (m: string) => new FilesError(413, "body_too_large", m);
  const validate = (kind: Kind, body: unknown): Body => {
    if (body && typeof body === "object") {
      if (Buffer.byteLength(JSON.stringify(body), "utf8") > MAX_BODY_BYTES) throw tooLarge("A session body is at most 5 MB");
      if (kind === "frag") for (const f of ["messages", "notes"] as const) {
        const list = (body as Body)[f];
        if (Array.isArray(list) && list.some((x) => typeof x?.text === "string" && Buffer.byteLength(x.text, "utf8") > MAX_ITEM_TEXT_BYTES)) {
          throw tooLarge("An item text is at most 64 KB");
        }
      }
    }
    const schema = kind === "frag" ? FragSessionBody : ShatterSessionBody;
    if (!schema.safeParse(body).success) throw bad(`Invalid ${kind} session body`, "invalid_body");
    return body as Body;
  };
  const checkScope = (scope: unknown) => {
    if (scope === undefined || scope === "shared") return;
    if (scope === "local") throw bad("Local sessions never reach core", "scope_local");
    throw bad("scope must be shared", "bad_scope");
  };
  const emit = (r: { user_id: string; id: string }, type: string, payload: Record<string, unknown>) =>
    deps.publish({ topic: "sessions", type, userId: r.user_id, subject: { kind: "session", id: r.id }, payload });

  function save(r: Row, body: Body, times: Times, modifiedMs: number): Row {
    const version = r.version + 1;
    db().prepare("UPDATE sessions SET body = ?, times = ?, version = ?, modified_ms = ? WHERE id = ? AND version = ?")
      .run(JSON.stringify(body), JSON.stringify(times), version, modifiedMs, r.id, r.version);
    const out = { ...r, body: JSON.stringify(body), times: JSON.stringify(times), version, modified_ms: modifiedMs };
    emit(out, "session.updated", { version });
    return out;
  }

  /** Append one item to a frag session (synchronous: concurrent appends serialise). */
  function append(r: Row, field: ItemField, fields: Record<string, unknown>, clientId?: string): { row: Row; item: Item } {
    if (r.kind !== "frag") throw bad("This session kind takes no items", "items_not_supported");
    // (A) an append needs room for a full-size item, so a session at the cap stays closed to small appends too.
    if (Buffer.byteLength(r.body, "utf8") + MAX_ITEM_TEXT_BYTES > MAX_BODY_BYTES) throw tooLarge("This session is full (5 MB)");
    const body = JSON.parse(r.body) as Body;
    const ids = new Set(ITEM_FIELDS.flatMap((f) => ((body[f] as Item[] | undefined) ?? []).map((x) => x.id)));
    if (clientId !== undefined && ids.has(clientId)) throw new FilesError(409, "duplicate_id", "An item with this id already exists");
    let id = clientId ?? randomUUID();
    while (ids.has(id)) id = randomUUID();
    const t = now();
    const item = { id, ...fields, at: iso(t) } as Item;
    body[field] = [...((body[field] as Item[] | undefined) ?? []), item];
    validate("frag", body);
    const times = JSON.parse(r.times) as Times;
    times.i[`${field}:${id}`] = t;
    return { row: save(r, body, times, t), item };
  }

  function mergeInto(r: Row, incoming: Body, t: number): { body: Body; times: Times } {
    const body = JSON.parse(r.body) as Body;
    const times = JSON.parse(r.times) as Times;
    const base = r.created_ms;
    const own = (o: Record<string, number>, k: string) => (Object.hasOwn(o, k) ? o[k] : base);
    for (const [k, v] of Object.entries(incoming)) {
      if (k === "__proto__" || k === "ownerDevice") continue; // never pollutes; ownerDevice is the record's (A)
      if (r.kind === "frag" && (ITEM_FIELDS as readonly string[]).includes(k)) {
        if (!Array.isArray(v)) throw bad(`${k} must be a list`, "invalid_body");
        const list = [...((body[k] as Item[] | undefined) ?? [])];
        const pos = new Map(list.map((x, i) => [x.id, i]));
        for (const it of v as Item[]) {
          if (!it || typeof it !== "object" || typeof it.id !== "string") throw bad(`Invalid ${k} item`, "invalid_body");
          const key = `${k}:${it.id}`;
          const i = pos.get(it.id);
          if (i === undefined) { pos.set(it.id, list.length); list.push(it); times.i[key] = t; }
          else if (t >= own(times.i, key)) { list[i] = it; times.i[key] = t; }
        }
        // Ordered by `at`; existing items first on a tie (stable sort).
        body[k] = list.map((x, i) => ({ x, i })).sort((a, b) => (Date.parse(a.x.at) - Date.parse(b.x.at)) || (a.i - b.i)).map((e) => e.x);
      } else if (t >= own(times.f, k)) {
        body[k] = v;
        times.f[k] = t;
      }
    }
    return { body, times };
  }

  function register(app: FastifyInstance) {
    app.post("/api/v1/sessions", { bodyLimit: ROUTE_BODY_LIMIT }, async (req, reply) => {
      const c = need(req, "sessions");
      const p = createBody.safeParse(req.body);
      if (!p.success) throw bad("Invalid session");
      const b = p.data;
      if (!(SESSION_KINDS as readonly string[]).includes(b.kind)) throw bad("kind must be shatter or frag", "bad_kind");
      checkScope(b.scope);
      const kind = b.kind as Kind;
      const body = validate(kind, b.body);
      const rawKey = req.headers["idempotency-key"];
      const key = typeof rawKey === "string" && rawKey.length > 0 && rawKey.length <= 200 ? rawKey : undefined;
      if (key) {
        const prior = db().prepare("SELECT session_id FROM session_idempotency WHERE user_id = ? AND key = ?").get(c.userId, key) as { session_id: string } | undefined;
        if (prior) {
          const r = db().prepare("SELECT * FROM sessions WHERE id = ?").get(prior.session_id) as Row | undefined;
          if (r) return reply.code(200).send(toRecord(r));
        }
      }
      const id = `ses-${randomUUID()}`, t = now();
      db().prepare(`INSERT INTO sessions (id, user_id, kind, owner_app, scope, owner_device, shared_id, version, created_ms, modified_ms, body, times)
        VALUES (?, ?, ?, ?, 'shared', ?, ?, 1, ?, ?, ?, ?)`)
        .run(id, c.userId, kind, b.ownerApp, c.deviceId, b.sharedId ?? null, t, t, JSON.stringify(body), JSON.stringify({ f: {}, i: {} }));
      if (key) db().prepare("INSERT OR REPLACE INTO session_idempotency (user_id, key, session_id) VALUES (?, ?, ?)").run(c.userId, key, id);
      const r = load(c.userId, id);
      emit(r, "session.updated", { version: 1 });
      return reply.code(201).header("etag", `"1"`).send(toRecord(r));
    });

    app.get<{ Querystring: { kind?: string; app?: string; limit?: string; cursor?: string } }>("/api/v1/sessions", async (req) => {
      const c = need(req, "sessions");
      const q = req.query;
      if (q.kind !== undefined && !(SESSION_KINDS as readonly string[]).includes(q.kind)) throw bad("Unknown kind", "bad_kind");
      if (q.app !== undefined && !SourceApp.safeParse(q.app).success) throw bad("Unknown app");
      let limit = DEFAULT_LIMIT;
      if (q.limit !== undefined) {
        if (!/^\d{1,4}$/.test(q.limit) || Number(q.limit) < 1) throw bad("Invalid limit");
        limit = Math.min(Number(q.limit), MAX_LIMIT);
      }
      let off = 0;
      if (q.cursor !== undefined) {
        if (!/^\d{1,9}$/.test(q.cursor)) throw bad("Invalid cursor", "bad_cursor");
        off = Number(q.cursor);
      }
      const where = ["user_id = ?"]; const args: (string | number)[] = [c.userId];
      if (q.kind) { where.push("kind = ?"); args.push(q.kind); }
      if (q.app) { where.push("owner_app = ?"); args.push(q.app); }
      const rows = db().prepare(`SELECT * FROM sessions WHERE ${where.join(" AND ")} ORDER BY modified_ms DESC, seq DESC LIMIT ? OFFSET ?`)
        .all(...args, limit + 1, off) as unknown as Row[];
      const more = rows.length > limit;
      return { items: rows.slice(0, limit).map(toRecord), nextCursor: more ? String(off + limit) : null };
    });

    app.get<{ Params: { id: string } }>("/api/v1/sessions/:id", async (req, reply) => {
      const c = need(req, "sessions");
      const r = load(c.userId, req.params.id);
      return reply.header("etag", `"${r.version}"`).send(toRecord(r));
    });

    app.put<{ Params: { id: string }; Querystring: { merge?: string } }>("/api/v1/sessions/:id", { bodyLimit: ROUTE_BODY_LIMIT }, async (req, reply) => {
      const c = need(req, "sessions");
      const r = load(c.userId, req.params.id);
      if (r.kind === "voice") throw new HttpError(403, "forbidden", "Voice session records are written by core only");
      const env = (req.body ?? {}) as { body?: unknown; scope?: unknown; changedAt?: unknown };
      if (typeof env !== "object" || Array.isArray(env)) throw bad("Invalid request");
      checkScope(env.scope);
      let body: Body, times: Times, modified: number;
      if (req.query.merge === "1" || req.query.merge === "true") {
        // LOCAL-SHARED 7-8: per top-level field, the later change wins; items are a union by id. If-Match ignored (A).
        if (!env.body || typeof env.body !== "object" || Array.isArray(env.body)) throw bad("body must be an object", "invalid_body");
        let t = now();
        if (env.changedAt !== undefined) {
          if (!IsoAt.safeParse(env.changedAt).success) throw bad("changedAt must be an ISO time");
          t = Date.parse(env.changedAt as string);
          if (t > now() + MAX_CLOCK_SKEW_MS) t = now(); // a device clock far ahead never pins a field (A)
        }
        ({ body, times } = mergeInto(r, env.body as Body, t));
        validate(r.kind, body);
        modified = Math.max(r.modified_ms, t);
      } else {
        const h = req.headers["if-match"];
        if (h === undefined) throw new FilesError(428, "missing_if_match", "PUT needs If-Match: <version>");
        const v = (Array.isArray(h) ? h[0] : h).trim().replace(/^W\//, "").replace(/^"(.*)"$/, "$1");
        if (!/^\d{1,15}$/.test(v)) throw bad("If-Match must be the session's version", "bad_if_match");
        if (Number(v) !== r.version) return reply.code(412).header("etag", `"${r.version}"`).send({ code: "stale", message: "The session changed since this version", currentVersion: r.version });
        body = validate(r.kind, env.body);
        const old = JSON.parse(r.body) as Body;
        times = JSON.parse(r.times) as Times;
        const t = now();
        if (r.kind === "frag") {
          // r2 B1 (A): items are never changed, removed, reordered or added by PUT; only POST /items appends.
          for (const f of ITEM_FIELDS) {
            if (!isDeepStrictEqual(old[f] ?? [], body[f] ?? [])) {
              return reply.code(409).send({ code: "append_only", message: `${f} are append-only: send them unchanged; add items with POST /sessions/{id}/items` });
            }
          }
        }
        for (const k of new Set([...Object.keys(old), ...Object.keys(body)])) {
          if (JSON.stringify(old[k]) !== JSON.stringify(body[k])) times.f[k] = t;
        }
        modified = t;
      }
      const out = save(r, body, times, modified);
      return reply.header("etag", `"${out.version}"`).send(toRecord(out));
    });

    app.delete<{ Params: { id: string } }>("/api/v1/sessions/:id", async (req, reply) => {
      const c = need(req, "sessions");
      const r = load(c.userId, req.params.id);
      db().prepare("DELETE FROM sessions WHERE id = ?").run(r.id);
      db().prepare("DELETE FROM session_idempotency WHERE session_id = ?").run(r.id);
      emit(r, "session.updated", { deleted: true });
      return reply.code(204).send();
    });

    app.post<{ Params: { id: string } }>("/api/v1/sessions/:id/items", { bodyLimit: ROUTE_BODY_LIMIT }, async (req, reply) => {
      const c = need(req, "sessions");
      const r = load(c.userId, req.params.id);
      if (r.kind !== "frag") throw bad("This session kind takes no items", "items_not_supported");
      const p = itemBody.safeParse(req.body);
      if (!p.success) throw bad("Invalid item");
      const { type, id, ...fields } = p.data;
      const { item } = append(r, ITEM_FIELD[type], fields, id);
      return reply.code(201).send(item);
    });

    app.post<{ Params: { id: string } }>("/api/v1/sessions/:id/notes", async (req, reply) => {
      const c = need(req, "sessions");
      const r = load(c.userId, req.params.id);
      if (r.kind !== "frag") throw bad("Notes belong to frag sessions", "items_not_supported");
      const p = textBody.safeParse(req.body);
      if (!p.success) throw bad("text is required");
      const { item } = append(r, "notes", { text: p.data.text });
      emit(r, "frag.note.added", { sessionId: r.id, noteId: item.id });
      return reply.code(201).send(item);
    });

    app.post<{ Params: { id: string } }>("/api/v1/sessions/:id/messages", async (req, reply) => {
      const c = need(req, "sessions", "ai");
      const r = load(c.userId, req.params.id);
      if (r.kind !== "frag") throw bad("Messages belong to frag sessions", "items_not_supported");
      const p = textBody.safeParse(req.body);
      if (!p.success) throw bad("text is required");
      if (!deps.ai.hasConfig(c.userId)) throw new HttpError(409, "ai_not_configured", "No AI service is configured for this user");
      const { row, item: userMsg } = append(r, "messages", { role: "user", text: p.data.text });
      const messageId = randomUUID();
      void reply_(c, row, messageId);
      return reply.code(202).send({ messageId, userMessageId: userMsg.id, version: row.version });
    });
  }

  /** Streams the assistant reply as frag.delta, stores it, then frag.done. Errors carry no key or text (A). */
  async function reply_(c: { userId: string; deviceId: string }, row: Row, messageId: string) {
    const body = JSON.parse(row.body) as Body;
    const input = { sessionId: row.id, messages: (body.messages as Item[]).map((m) => ({ role: m.role, text: m.text })) };
    const chunks: string[] = [];
    const done = (payload: Record<string, unknown>) => emit(row, "frag.done", { sessionId: row.id, messageId, ...payload });
    try {
      for await (const text of deps.ai.run(c, "frag.ask", input, "hoard")) {
        chunks.push(text);
        deps.publish({ topic: "sessions", type: "frag.delta", userId: row.user_id, subject: { kind: "session", id: row.id }, payload: { sessionId: row.id, messageId, text }, live: true });
      }
    } catch {
      done({ error: "The AI service failed" });
      return;
    }
    try {
      const cur = db().prepare("SELECT * FROM sessions WHERE id = ? AND user_id = ?").get(row.id, c.userId) as Row | undefined;
      if (!cur) { done({ error: "The session was deleted" }); return; }
      const { row: out } = append(cur, "messages", { role: "assistant", text: chunks.join("") }, messageId);
      done({ version: out.version });
    } catch {
      done({ error: "The reply could not be stored" });
    }
  }

  /** V7: core-created `voice` records (ownerApp frag, scope shared). Clients cannot create or PUT them. */
  const voice = {
    newId: () => `ses-${randomUUID()}`,
    create(c: { userId: string; deviceId: string }, id: string, body: Body): { id: string; version: number } {
      const t = now();
      db().prepare(`INSERT INTO sessions (id, user_id, kind, owner_app, scope, owner_device, shared_id, version, created_ms, modified_ms, body, times)
        VALUES (?, ?, 'voice', 'frag', 'shared', ?, NULL, 1, ?, ?, ?, ?)`)
        .run(id, c.userId, c.deviceId, t, t, JSON.stringify(body), JSON.stringify({ f: {}, i: {} }));
      emit({ user_id: c.userId, id }, "session.updated", { version: 1 });
      return { id, version: 1 };
    },
    update(userId: string, id: string, body: Body): { version: number } {
      const r = load(userId, id);
      if (r.kind !== "voice") throw bad("Not a voice session");
      return { version: save(r, body, JSON.parse(r.times) as Times, now()).version };
    },
  };

  return { register, voice };
}
