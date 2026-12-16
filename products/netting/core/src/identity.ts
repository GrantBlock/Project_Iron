// SPDX-License-Identifier: AGPL-3.0-only
// Identity and auth (SPEC 2.1, 4, 6; TEST-CONTRACT NT03): users and roles, pairing codes,
// device tokens with scopes, revoke. Tokens and codes are stored as SHA-256 hashes only.
// The zod bodies move to @netting/api once NT02 lands (TEST-CONTRACT NT03).
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { HeadscaleAdapter } from "./adapters/headscale";
import { safeEqualHash, BoundedMap, BRUTE_MAX_ENTRIES } from "./security";

export const SCOPES = [
  "status", "files:read", "files:write", "clips", "sessions", "ai", "voice", "schedules", "remote", "ports", "admin",
] as const;
export type Scope = (typeof SCOPES)[number];
export const ROLES = ["admin", "member"] as const;
export type Role = (typeof ROLES)[number];
export const PAIR_KINDS = ["pc", "phone", "browser"] as const;
export type PairKind = (typeof PAIR_KINDS)[number];
export type DeviceKind = "host" | "pc" | "phone" | "tablet" | "browser";
export const OSES = ["windows", "linux", "macos", "ios", "android"] as const;

/** Default scopes per kind (A, TEST-CONTRACT NT03). Never `admin`. */
export const DEFAULT_SCOPES: Record<PairKind, Scope[]> = {
  pc: ["status", "files:read", "files:write", "clips", "sessions", "ai", "voice", "schedules", "remote", "ports"],
  phone: ["status", "files:read", "files:write", "clips", "sessions", "ai", "voice"],
  browser: ["status", "files:read", "files:write", "sessions", "ai", "voice"],
};
const TAGS: Record<DeviceKind, string[]> = {
  host: ["tag:host"], pc: ["tag:pc"], phone: ["tag:phone"], tablet: ["tag:phone"], browser: [],
};

export const CODE_TTL_MS = 10 * 60_000;
export const BRUTE_MAX_FAILS = 5;
export const BRUTE_WINDOW_MS = 15 * 60_000; // (A) real-time window for counting wrong codes
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789"; // no 0/O, 1/I/L
const CODE_LEN = 8;

export interface Clock { now(): number }

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const unauthorized = () => new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
const forbidden = () => new HttpError(403, "forbidden", "This device lacks the scope or role for this call");
const notFound = (what: string) => new HttpError(404, "not_found", `${what} not found`);
const badRequest = (message = "Invalid request body") => new HttpError(400, "bad_request", message);

export const sha256hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const normCode = (c: string) => c.trim().toUpperCase();
const newToken = () => "nt_" + randomBytes(32).toString("base64url");
function newCode(): string {
  let s = "";
  for (let i = 0; i < CODE_LEN; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

interface UserRow { id: string; name: string; role: Role; created_at: string }
interface DeviceRow {
  id: string; user_id: string; name: string; kind: DeviceKind; os: string; headscale_node_id: string;
  tags: string; capabilities: string; scopes: string; paired_at: string; revoked_at: string | null;
}
interface AuthCtx { user: UserRow; device: DeviceRow; scopes: Scope[] }

declare module "fastify" {
  interface FastifyRequest { auth?: AuthCtx }
}

const userJson = (u: UserRow) => ({ id: u.id, name: u.name, role: u.role, createdAt: u.created_at });
function deviceJson(d: DeviceRow, lastUsed?: string | null) {
  return {
    id: d.id, userId: d.user_id, name: d.name, kind: d.kind, os: d.os,
    headscaleNodeId: d.headscale_node_id, tags: JSON.parse(d.tags) as string[],
    online: false, lastSeen: lastUsed ?? d.paired_at,
    capabilities: JSON.parse(d.capabilities) as string[], scopes: JSON.parse(d.scopes) as Scope[],
    pairedAt: d.paired_at, ...(d.revoked_at ? { revokedAt: d.revoked_at } : {}),
  };
}

const userBody = z.object({ name: z.string().trim().min(1).max(100), role: z.enum(ROLES) });
const userPatch = z.object({ name: z.string().trim().min(1).max(100).optional(), role: z.enum(ROLES).optional() });
/** NR8: name only (rules as POST /users); any other field, a password included, is 400. */
const firstAdminBody = z.object({ name: z.string().trim().min(1).max(100) }).strict();
const codeBody = z.object({ kind: z.enum(PAIR_KINDS), userId: z.string().min(1) });
const pairBody = z.object({
  code: z.string().min(1).max(64), name: z.string().trim().min(1).max(100), kind: z.enum(PAIR_KINDS),
  os: z.enum(OSES), headscaleNodeId: z.string().min(1).max(200).optional(),
});
const devicePatch = z.object({ name: z.string().trim().min(1).max(100).optional(), scopes: z.array(z.enum(SCOPES)).optional() });

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw badRequest();
  return r.data;
}

export interface IdentityDeps {
  db: () => DatabaseSync;
  clock: Clock;
  headscale: HeadscaleAdapter;
  /** Called after a device is revoked (NT05 closes its event streams). */
  onRevoke?: (deviceId: string) => void;
}

/** Paths reachable without a token. Everything else under /api/v1 needs one (checked before routing). */
const PUBLIC = new Set(["GET /api/v1/health", "HEAD /api/v1/health", "POST /api/v1/devices/pair"]);

/** NR2 r2: marker capability core sets on its own service devices (never set by pairing or PATCH). */
export const serviceMarker = (name: string) => `netting-service:${name}`;

export function createIdentity(deps: IdentityDeps) {
  const iso = () => new Date(deps.clock.now()).toISOString();
  // brute force, real time (SPEC 6); keyed by socket address (trustProxy off), bounded (NT15)
  const fails = new BoundedMap<string, { n: number; first: number }>(BRUTE_MAX_ENTRIES, (v) => v.n >= BRUTE_MAX_FAILS && Date.now() - v.first <= BRUTE_WINDOW_MS);

  function insertDevice(userId: string, o: { name: string; kind: DeviceKind; os: string; headscaleNodeId?: string; scopes: Scope[]; capabilities?: string[] }) {
    const db = deps.db();
    const id = randomUUID();
    const now = iso();
    db.prepare(`INSERT INTO devices (id, user_id, name, kind, os, headscale_node_id, tags, capabilities, scopes, paired_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, userId, o.name, o.kind, o.os, o.headscaleNodeId ?? `pending-${randomUUID()}`,
      JSON.stringify(TAGS[o.kind]), JSON.stringify(o.capabilities ?? []), JSON.stringify(o.scopes), now);
    const token = newToken();
    db.prepare("INSERT INTO device_tokens (id, device_id, token_hash, created_at) VALUES (?, ?, ?, ?)")
      .run(randomUUID(), id, sha256hex(token), now);
    return { deviceId: id, token };
  }

  /** One-time pairing code for a user: stored as a SHA-256 hash only, expires after CODE_TTL_MS. The plain code is returned once. */
  function issuePairingCode(userId: string, kind: PairKind): { code: string; expiresAt: string } {
    const code = newCode();
    const expiresAt = new Date(deps.clock.now() + CODE_TTL_MS).toISOString();
    deps.db().prepare("INSERT INTO pairing_codes (id, user_id, kind, code_hash, expires_at) VALUES (?, ?, ?, ?, ?)")
      .run(randomUUID(), userId, kind, sha256hex(normCode(code)), expiresAt);
    return { code, expiresAt };
  }

  /**
   * NR8: the first admin user, made during first-run, plus a one-time `pc` pairing code for it (no passwords).
   * Atomic: the check and both inserts run in one BEGIN IMMEDIATE transaction, so concurrent calls (even from another
   * process on the same database) make one admin. Returns undefined when an admin already exists. Throws 400 on a bad body.
   */
  function createFirstAdmin(body: unknown): { user: { id: string; name: string; role: "admin" }; pairingCode: string; expiresAt: string } | undefined {
    const b = parse(firstAdminBody, body);
    const db = deps.db();
    db.exec("BEGIN IMMEDIATE");
    try {
      if (db.prepare("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").get()) { db.exec("ROLLBACK"); return undefined; }
      const id = randomUUID();
      db.prepare("INSERT INTO users (id, name, role, created_at) VALUES (?, ?, 'admin', ?)").run(id, b.name, iso());
      const { code, expiresAt } = issuePairingCode(id, "pc");
      db.exec("COMMIT");
      return { user: { id, name: b.name, role: "admin" }, pairingCode: code, expiresAt };
    } catch (e) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw e;
    }
  }

  /**
   * NR8 (A): a fresh one-time `pc` pairing code for the first admin, for POST /setup/admin/code during first-run. Every
   * earlier unused pairing code of that admin is revoked (marked used) in the same transaction, so only the newest works.
   * Returns undefined when no admin exists. The plain code is returned once and never stored.
   */
  function reissueFirstAdminCode(): { pairingCode: string; expiresAt: string } | undefined {
    const db = deps.db();
    db.exec("BEGIN IMMEDIATE");
    try {
      const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY created_at, id LIMIT 1").get() as { id: string } | undefined;
      if (!admin) { db.exec("ROLLBACK"); return undefined; }
      db.prepare("UPDATE pairing_codes SET used_at = ? WHERE user_id = ? AND used_at IS NULL").run(iso(), admin.id);
      const { code, expiresAt } = issuePairingCode(admin.id, "pc");
      db.exec("COMMIT");
      return { pairingCode: code, expiresAt };
    } catch (e) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw e;
    }
  }

  /** Test hook only: one admin user and a host bootstrap device with every scope. */
  function bootstrap(): { userId: string; token: string } {
    const db = deps.db();
    let admin = db.prepare("SELECT * FROM users WHERE name = '[admin]'").get() as UserRow | undefined;
    if (!admin) {
      const id = randomUUID();
      db.prepare("INSERT INTO users (id, name, role, created_at) VALUES (?, '[admin]', 'admin', ?)").run(id, iso());
      admin = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as unknown as UserRow;
    }
    const { token } = insertDevice(admin.id, { name: "[bootstrap]", kind: "host", os: "linux", scopes: [...SCOPES] });
    return { userId: admin.id, token };
  }

  /**
   * NR2: the token of a host service device (e.g. `speech`) owned by the oldest admin, with exactly `scopes`. Only the
   * host's own service device counts: kind `host`, owned by that admin, carrying the core-set marker capability
   * `netting-service:<name>` (NR2 r2: a user-paired device that happens to be named `speech` is never touched, and a
   * renamed service device is still found). When a live one exists, its old tokens are revoked and it gets a new one (one
   * live device, one live token); else a new device is made. Throws when there is no admin user. Returns the new token.
   */
  function issueServiceDevice(name: string, scopes: Scope[]): string {
    const db = deps.db();
    const admin = db.prepare("SELECT * FROM users WHERE role = 'admin' ORDER BY created_at, id LIMIT 1").get() as UserRow | undefined;
    if (!admin) throw new Error(`no admin user: cannot issue the ${name} service token`);
    const marker = JSON.stringify([serviceMarker(name)]);
    const live = db.prepare("SELECT id FROM devices WHERE user_id = ? AND kind = 'host' AND capabilities = ? AND revoked_at IS NULL ORDER BY paired_at, id")
      .all(admin.id, marker) as { id: string }[];
    const now = iso();
    const [keep, ...extra] = live;
    for (const d of extra) { // (A) more than one live device of that name: only the oldest is kept
      db.prepare("UPDATE devices SET revoked_at = ? WHERE id = ?").run(now, d.id);
      db.prepare("UPDATE device_tokens SET revoked_at = ? WHERE device_id = ? AND revoked_at IS NULL").run(now, d.id);
      deps.onRevoke?.(d.id);
    }
    if (!keep) return insertDevice(admin.id, { name, kind: "host", os: "linux", scopes: [...scopes], capabilities: [serviceMarker(name)] }).token;
    db.prepare("UPDATE device_tokens SET revoked_at = ? WHERE device_id = ? AND revoked_at IS NULL").run(now, keep.id);
    db.prepare("UPDATE devices SET scopes = ? WHERE id = ?").run(JSON.stringify([...scopes]), keep.id);
    const token = newToken();
    db.prepare("INSERT INTO device_tokens (id, device_id, token_hash, created_at) VALUES (?, ?, ?, ?)")
      .run(randomUUID(), keep.id, sha256hex(token), now);
    return token;
  }

  const hasAdmin = () => !!deps.db().prepare("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").get();

  function authenticate(req: FastifyRequest): AuthCtx {
    const h = req.headers.authorization;
    const m = typeof h === "string" ? /^Bearer ([A-Za-z0-9_\-.~+/=]{1,512})$/.exec(h.trim()) : null;
    if (!m) throw unauthorized();
    const db = deps.db();
    const hash = sha256hex(m[1]);
    const row = db.prepare(`SELECT t.id AS token_id, t.token_hash AS token_hash, d.* FROM device_tokens t JOIN devices d ON d.id = t.device_id
      WHERE t.token_hash = ? AND t.revoked_at IS NULL AND d.revoked_at IS NULL`).get(hash) as (DeviceRow & { token_id: string; token_hash: string }) | undefined;
    if (!row || !safeEqualHash(row.token_hash, hash)) throw unauthorized();
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(row.user_id) as UserRow | undefined;
    if (!user) throw unauthorized();
    db.prepare("UPDATE device_tokens SET last_used_at = ? WHERE id = ?").run(iso(), row.token_id);
    const { token_id: _t, token_hash: _h, ...device } = row;
    return { user, device, scopes: JSON.parse(device.scopes) as Scope[] };
  }

  const lastAdmin = (userId: string) =>
    !(deps.db().prepare("SELECT 1 FROM users WHERE role = 'admin' AND id <> ? LIMIT 1").get(userId));
  const fail = (ip: string) => {
    const cur = fails.get(ip) ?? { n: 0, first: Date.now() };
    cur.n++;
    fails.set(ip, cur);
  };

  const ctx = (req: FastifyRequest) => { if (!req.auth) throw unauthorized(); return req.auth; };
  function need(req: FastifyRequest, scope: Scope) {
    const a = ctx(req);
    if (!a.scopes.includes(scope)) throw forbidden();
    return a;
  }
  function needAdmin(req: FastifyRequest) {
    const a = need(req, "admin");
    if (a.user.role !== "admin") throw forbidden();
    return a;
  }
  const isAdmin = (a: AuthCtx) => a.user.role === "admin" && a.scopes.includes("admin");

  function register(app: FastifyInstance) {
    app.decorateRequest("auth", undefined);

    app.addHook("onRequest", async (req) => {
      const path = req.url.split("?")[0];
      if (path !== "/api/v1" && !path.startsWith("/api/v1/")) return;
      if (PUBLIC.has(`${req.method} ${path}`)) return;
      req.auth = authenticate(req);
    });

    app.setNotFoundHandler(async (req, reply) => {
      const path = req.url.split("?")[0];
      if ((path === "/api/v1" || path.startsWith("/api/v1/")) && !req.auth && !PUBLIC.has(`${req.method} ${path}`)) {
        req.auth = authenticate(req); // throws 401 when the hook did not run
      }
      return reply.code(404).send({ code: "not_found", message: "No such path" });
    });

    app.setErrorHandler(async (err: unknown, _req, reply: FastifyReply) => {
      if (err instanceof HttpError) return reply.code(err.status).send({ code: err.code, message: err.message });
      if ((err as { code?: string }).code === "FST_ERR_CTP_BODY_TOO_LARGE") {
        return reply.code(413).send({ code: "too_large", message: "Request body is over the 1 MB limit" });
      }
      const status = (err as { statusCode?: number }).statusCode;
      if (status && status >= 400 && status < 500) {
        return reply.code(status).send({ code: "bad_request", message: "Invalid request" });
      }
      return reply.code(500).send({ code: "internal", message: "Internal error" });
    });

    // Users (admin)
    app.post("/api/v1/users", async (req, reply) => {
      needAdmin(req);
      const b = parse(userBody, req.body);
      const db = deps.db();
      if (db.prepare("SELECT 1 FROM users WHERE name = ?").get(b.name)) throw new HttpError(409, "conflict", "A user with that name exists");
      const id = randomUUID();
      db.prepare("INSERT INTO users (id, name, role, created_at) VALUES (?, ?, ?, ?)").run(id, b.name, b.role, iso());
      return reply.code(201).send(userJson(db.prepare("SELECT * FROM users WHERE id = ?").get(id) as unknown as UserRow));
    });
    app.get("/api/v1/users", async (req) => {
      needAdmin(req);
      const rows = deps.db().prepare("SELECT * FROM users ORDER BY created_at, id").all() as unknown as UserRow[];
      return { items: rows.map(userJson), nextCursor: null };
    });
    app.patch<{ Params: { id: string } }>("/api/v1/users/:id", async (req) => {
      needAdmin(req);
      const b = parse(userPatch, req.body);
      const db = deps.db();
      const u = db.prepare("SELECT * FROM users WHERE id = ?").get(req.params.id) as UserRow | undefined;
      if (!u) throw notFound("User");
      if (b.name !== undefined && b.name !== u.name && db.prepare("SELECT 1 FROM users WHERE name = ?").get(b.name)) {
        throw new HttpError(409, "conflict", "A user with that name exists");
      }
      if (u.role === "admin" && b.role === "member" && lastAdmin(u.id)) throw new HttpError(409, "last_admin", "The last admin cannot be demoted");
      db.prepare("UPDATE users SET name = ?, role = ? WHERE id = ?").run(b.name ?? u.name, b.role ?? u.role, u.id);
      return userJson(db.prepare("SELECT * FROM users WHERE id = ?").get(u.id) as unknown as UserRow);
    });

    // (A) DELETE /users/{id}: only the last-admin guard is built; deleting other users is a later ticket.
    app.delete<{ Params: { id: string } }>("/api/v1/users/:id", async (req, reply) => {
      needAdmin(req);
      const u = deps.db().prepare("SELECT * FROM users WHERE id = ?").get(req.params.id) as UserRow | undefined;
      if (!u) throw notFound("User");
      if (u.role === "admin" && lastAdmin(u.id)) throw new HttpError(409, "last_admin", "The last admin cannot be deleted");
      return reply.code(405).send({ code: "not_supported", message: "Deleting users is not built yet" });
    });

    // Pairing
    app.post("/api/v1/pairing-codes", async (req, reply) => {
      needAdmin(req);
      const b = parse(codeBody, req.body);
      const db = deps.db();
      if (!db.prepare("SELECT 1 FROM users WHERE id = ?").get(b.userId)) throw notFound("User");
      return reply.code(201).send(issuePairingCode(b.userId, b.kind));
    });

    app.post("/api/v1/devices/pair", async (req, reply) => {
      const ip = req.ip;
      const realNow = Date.now();
      const f = fails.get(ip);
      if (f && realNow - f.first > BRUTE_WINDOW_MS) fails.delete(ip);
      if ((fails.get(ip)?.n ?? 0) >= BRUTE_MAX_FAILS) throw new HttpError(429, "rate_limited", "Too many wrong codes; try later");
      const b = parse(pairBody, req.body);
      const db = deps.db();
      const pc = db.prepare("SELECT * FROM pairing_codes WHERE code_hash = ? AND used_at IS NULL")
        .get(sha256hex(normCode(b.code))) as { id: string; user_id: string; kind: PairKind; expires_at: string } | undefined;
      if (!pc || deps.clock.now() > Date.parse(pc.expires_at)) {
        fail(ip);
        throw unauthorized();
      }
      if (pc.kind !== b.kind) { fail(ip); throw badRequest("kind does not match the pairing code"); } // counts (ISSUES 8)
      fails.delete(ip);
      db.prepare("UPDATE pairing_codes SET used_at = ? WHERE id = ?").run(iso(), pc.id);
      const scopes = [...DEFAULT_SCOPES[pc.kind]];
      const { deviceId, token } = insertDevice(pc.user_id, { name: b.name, kind: pc.kind, os: b.os, headscaleNodeId: b.headscaleNodeId, scopes });
      return reply.code(201).send({ deviceId, token, scopes });
    });

    // Me and devices
    app.get("/api/v1/me", async (req) => {
      const a = need(req, "status");
      return { user: userJson(a.user), device: deviceJson(a.device) };
    });

    const lastUsedSql = "(SELECT MAX(last_used_at) FROM device_tokens t WHERE t.device_id = d.id) AS last_used";
    app.get("/api/v1/devices", async (req) => {
      const a = need(req, "status");
      const db = deps.db();
      const rows = (isAdmin(a)
        ? db.prepare(`SELECT d.*, ${lastUsedSql} FROM devices d ORDER BY paired_at, id`).all()
        : db.prepare(`SELECT d.*, ${lastUsedSql} FROM devices d WHERE user_id = ? ORDER BY paired_at, id`).all(a.user.id)
      ) as unknown as (DeviceRow & { last_used: string | null })[];
      return { items: rows.map((r) => deviceJson(r, r.last_used)), nextCursor: null };
    });

    app.patch<{ Params: { id: string } }>("/api/v1/devices/:id", async (req) => {
      needAdmin(req);
      const b = parse(devicePatch, req.body);
      const db = deps.db();
      const d = db.prepare("SELECT * FROM devices WHERE id = ? AND revoked_at IS NULL").get(req.params.id) as DeviceRow | undefined;
      if (!d) throw notFound("Device");
      let scopes = JSON.parse(d.scopes) as Scope[];
      if (b.scopes) {
        const owner = db.prepare("SELECT role FROM users WHERE id = ?").get(d.user_id) as { role: Role } | undefined;
        // Members get no more than their kind's defaults (TEST-CONTRACT NT03).
        if (owner?.role !== "admin" && d.kind in DEFAULT_SCOPES) {
          const allowed = DEFAULT_SCOPES[d.kind as PairKind];
          if (b.scopes.some((s) => !allowed.includes(s))) throw badRequest("scope not allowed for this device");
        }
        scopes = [...new Set(b.scopes)];
      }
      db.prepare("UPDATE devices SET name = ?, scopes = ? WHERE id = ?").run(b.name ?? d.name, JSON.stringify(scopes), d.id);
      return deviceJson(db.prepare("SELECT * FROM devices WHERE id = ?").get(d.id) as unknown as DeviceRow);
    });

    app.delete<{ Params: { id: string } }>("/api/v1/devices/:id", async (req, reply) => {
      needAdmin(req);
      const db = deps.db();
      const d = db.prepare("SELECT * FROM devices WHERE id = ? AND revoked_at IS NULL").get(req.params.id) as DeviceRow | undefined;
      if (!d) throw notFound("Device");
      const now = iso();
      db.prepare("UPDATE devices SET revoked_at = ? WHERE id = ?").run(now, d.id);
      db.prepare("UPDATE device_tokens SET revoked_at = ? WHERE device_id = ? AND revoked_at IS NULL").run(now, d.id);
      deps.onRevoke?.(d.id);
      try {
        await deps.headscale.expireNode(d.headscale_node_id);
      } catch {
        // (A) the token is revoked either way; the node expiry is retried by a later ticket.
      }
      return reply.code(204).send();
    });
  }

  return { register, bootstrap, authenticate, issueServiceDevice, hasAdmin, createFirstAdmin, reissueFirstAdminCode, bruteForceEntries: () => fails.size };
}
