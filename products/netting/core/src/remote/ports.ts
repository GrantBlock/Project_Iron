// SPDX-License-Identifier: AGPL-3.0-only
// Ports registry, health probes and the `<id>.ports.[netting-host]` proxy (SPEC 2.9, 3.2 Ports, 4 Port;
// TEST-CONTRACT NT11). Probes go through the ports adapter every 15 s; the proxy needs a per-port-host cookie
// (host-only, HttpOnly, Secure) issued by POST /ports/{id}/open and bound to the issuing device.
import { randomBytes } from "node:crypto";
import http, { type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import type { Duplex } from "node:stream";
import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { HttpError, sha256hex, type Clock } from "../identity";
import type { PublishInput } from "../events";
import { refuseUpgrade } from "./raw";
import { targetCheck, type TargetCheck } from "./targets";

export const PROBE_EVERY_MS = 15_000;
export const COOKIE_NAME = "netting_port";
export const COOKIE_TTL_MS = 12 * 3_600_000; // (A)

export interface ProbeTarget { deviceId: string; host: string; port: number; scheme: string; path: string }
export interface PortsAdapter {
  probe(t: ProbeTarget): Promise<boolean>;
  /** The PC's tailnet address for a device (A: undefined = unreachable). */
  resolveHost(deviceId: string): Promise<string | undefined>;
}

/** Default adapter (A): an HTTP(S) GET with a 5 s timeout; no address book yet, so every port reads down. */
export function defaultPorts(): PortsAdapter {
  return {
    async resolveHost() { return undefined; },
    probe(t) {
      return new Promise((resolve) => {
        const mod = t.scheme === "https" ? https : http;
        const req = mod.request({ host: t.host, port: t.port, path: t.path, method: "GET", timeout: 5000 }, (res) => { res.resume(); resolve((res.statusCode ?? 500) < 500); });
        req.on("timeout", () => req.destroy());
        req.on("error", () => resolve(false));
        req.end();
      });
    },
  };
}

/** r2 B3: upstream Set-Cookie is host-only (Domain removed) and may never set core's own cookie. */
export function hostOnlyCookies(h: IncomingHttpHeaders): IncomingHttpHeaders {
  const sc = h["set-cookie"];
  if (!sc) return h;
  const out = sc
    .filter((c) => c.split(";")[0].split("=")[0].trim().toLowerCase() !== COOKIE_NAME)
    .map((c) => c.split(";").filter((part, i) => i === 0 || !/^\s*domain\s*=/i.test(part)).join(";"));
  const { "set-cookie": _drop, ...rest } = h;
  return out.length ? { ...rest, "set-cookie": out } : rest;
}

export function migratePorts(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ports (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, device_id TEXT NOT NULL, label TEXT NOT NULL, project TEXT NOT NULL,
      port INTEGER NOT NULL, scheme TEXT NOT NULL, path TEXT NOT NULL, protocol TEXT NOT NULL, show_on_phones INTEGER NOT NULL,
      created_by TEXT NOT NULL, status TEXT NOT NULL, last_checked TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS port_cookies (
      hash TEXT PRIMARY KEY, port_id TEXT NOT NULL, device_id TEXT NOT NULL, expires_ms INTEGER NOT NULL);
  `);
}

interface PortRow {
  id: string; user_id: string; device_id: string; label: string; project: string; port: number; scheme: string; path: string;
  protocol: string; show_on_phones: number; created_by: string; status: string; last_checked: string | null; created_at: string;
}

const portNum = z.number().int().min(1).max(65535);
const scheme = z.enum(["http", "https"]);
const pathStr = z.string().startsWith("/").max(2000);
const createBody = z.object({
  label: z.string().trim().min(1).max(200), project: z.string().max(200).default(""), deviceId: z.string().min(1).max(200),
  port: portNum, scheme: scheme.default("http"), path: pathStr.default("/"), protocol: z.string().min(1).max(50).default("web"),
  showOnPhones: z.boolean().default(false), createdBy: z.string().min(1).max(100).default("user"),
});
const patchBody = z.object({
  label: z.string().trim().min(1).max(200).optional(), project: z.string().max(200).optional(), port: portNum.optional(),
  scheme: scheme.optional(), path: pathStr.optional(), protocol: z.string().min(1).max(50).optional(), showOnPhones: z.boolean().optional(),
});

const unauthorized = () => new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
const forbidden = () => new HttpError(403, "forbidden", "This device lacks the scope or role for this call");
const notFound = (m = "Port not found") => new HttpError(404, "not_found", m);
const badRequest = (m: string) => new HttpError(400, "bad_request", m);

export interface PortsDeps {
  db: () => DatabaseSync;
  clock: Clock;
  publish(e: PublishInput): unknown;
  adapter: PortsAdapter;
  publicHost: string;
  /** r2 B1: which hosts the proxy and probes may reach (default tailnet only). */
  targetAllowed?: TargetCheck;
}

export function createPorts(deps: PortsDeps) {
  const iso = () => new Date(deps.clock.now()).toISOString();
  const suffix = `.ports.${deps.publicHost.toLowerCase()}`;
  const nextProbe = new Map<string, number>();
  const inFlight = new Set<string>();
  const allowed = deps.targetAllowed ?? targetCheck();
  /** resolveHost, fail closed: anything but an allowed (tailnet) address is undefined. */
  async function targetHost(deviceId: string): Promise<string | undefined> {
    let h: string | undefined;
    try { h = await deps.adapter.resolveHost(deviceId); } catch { return undefined; }
    return typeof h === "string" && allowed(h) ? h : undefined;
  }

  function auth(req: FastifyRequest, read = false) {
    const a = req.auth;
    if (!a) throw unauthorized();
    if (!a.scopes.includes("ports") && !(read && a.scopes.includes("status"))) throw forbidden();
    return a;
  }
  type Auth = ReturnType<typeof auth>;
  const isAdmin = (a: Auth) => a.user.role === "admin" && a.scopes.includes("admin");
  const get = (id: string) => deps.db().prepare("SELECT * FROM ports WHERE id = ?").get(id) as PortRow | undefined;
  function visible(a: Auth, id: string) {
    const p = get(id);
    if (!p || (p.user_id !== a.user.id && !isAdmin(a))) throw notFound();
    return p;
  }
  const proxyUrl = (id: string) => `https://${id}${suffix}/`;
  function json(p: PortRow) {
    return {
      id: p.id, userId: p.user_id, label: p.label, project: p.project, deviceId: p.device_id, port: p.port, scheme: p.scheme,
      path: p.path, protocol: p.protocol, showOnPhones: !!p.show_on_phones, createdBy: p.created_by, status: p.status,
      ...(p.last_checked ? { lastChecked: p.last_checked } : {}), createdAt: p.created_at,
      ...(p.show_on_phones ? { proxyUrl: proxyUrl(p.id) } : {}),
    };
  }
  function publish(p: PortRow, type: string, payload: unknown) {
    try { deps.publish({ topic: "ports", type, userId: p.user_id, subject: { kind: "port", id: p.id }, payload }); } catch { /* shutdown */ }
  }

  async function probe(id: string) {
    if (inFlight.has(id)) return;
    inFlight.add(id);
    try {
      const p = get(id);
      if (!p) return;
      let up = false;
      try {
        const host = await targetHost(p.device_id);
        up = host ? await deps.adapter.probe({ deviceId: p.device_id, host, port: p.port, scheme: p.scheme, path: p.path }) === true : false;
      } catch { up = false; }
      const cur = get(id);
      if (!cur) return;
      const status = up ? "up" : "down";
      deps.db().prepare("UPDATE ports SET status = ?, last_checked = ? WHERE id = ?").run(status, iso(), id);
      if (status !== cur.status) publish(cur, "port.status", { status });
    } catch { /* db closed during shutdown */ } finally { inFlight.delete(id); }
  }

  function tick() {
    let rows: Array<{ id: string }>;
    try { rows = deps.db().prepare("SELECT id FROM ports").all() as Array<{ id: string }>; } catch { return; }
    const t = deps.clock.now();
    const live = new Set(rows.map((r) => r.id));
    for (const id of nextProbe.keys()) if (!live.has(id)) nextProbe.delete(id);
    for (const { id } of rows) {
      const due = nextProbe.get(id);
      if (due !== undefined && t < due) continue;
      nextProbe.set(id, t + PROBE_EVERY_MS);
      void probe(id);
    }
  }

  function register(app: FastifyInstance) {
    app.post("/api/v1/ports", async (req, reply) => {
      const a = auth(req);
      const r = createBody.safeParse(req.body);
      if (!r.success) throw badRequest("Invalid port");
      const b = r.data;
      const d = deps.db().prepare("SELECT user_id FROM devices WHERE id = ? AND revoked_at IS NULL").get(b.deviceId) as { user_id: string } | undefined;
      if (!d || (d.user_id !== a.user.id && !isAdmin(a))) throw notFound("Node not found");
      const id = randomBytes(8).toString("hex");
      deps.db().prepare(`INSERT INTO ports (id, user_id, device_id, label, project, port, scheme, path, protocol, show_on_phones, created_by, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown', ?)`)
        .run(id, a.user.id, b.deviceId, b.label, b.project, b.port, b.scheme, b.path, b.protocol, b.showOnPhones ? 1 : 0, b.createdBy, iso());
      const p = get(id)!;
      publish(p, "port.added", json(p));
      nextProbe.set(id, deps.clock.now() + PROBE_EVERY_MS);
      void probe(id);
      return reply.code(201).send(json(p));
    });

    app.get<{ Querystring: { mobile?: string } }>("/api/v1/ports", async (req) => {
      const a = auth(req, true);
      const db = deps.db();
      let rows = (isAdmin(a)
        ? db.prepare("SELECT * FROM ports ORDER BY created_at, id").all()
        : db.prepare("SELECT * FROM ports WHERE user_id = ? ORDER BY created_at, id").all(a.user.id)) as unknown as PortRow[];
      if (req.query.mobile === "1" || req.query.mobile === "true") rows = rows.filter((p) => p.show_on_phones);
      return { items: rows.map(json) };
    });

    app.patch<{ Params: { id: string } }>("/api/v1/ports/:id", async (req) => {
      const a = auth(req);
      const p = visible(a, req.params.id);
      const r = patchBody.safeParse(req.body);
      if (!r.success) throw badRequest("Invalid port");
      const b = r.data;
      deps.db().prepare("UPDATE ports SET label = ?, project = ?, port = ?, scheme = ?, path = ?, protocol = ?, show_on_phones = ? WHERE id = ?")
        .run(b.label ?? p.label, b.project ?? p.project, b.port ?? p.port, b.scheme ?? p.scheme, b.path ?? p.path, b.protocol ?? p.protocol,
          b.showOnPhones === undefined ? p.show_on_phones : b.showOnPhones ? 1 : 0, p.id);
      const n = get(p.id)!;
      publish(n, "port.updated", json(n));
      return json(n);
    });

    app.delete<{ Params: { id: string } }>("/api/v1/ports/:id", async (req, reply) => {
      const a = auth(req);
      const p = visible(a, req.params.id);
      deps.db().prepare("DELETE FROM ports WHERE id = ?").run(p.id);
      deps.db().prepare("DELETE FROM port_cookies WHERE port_id = ?").run(p.id);
      nextProbe.delete(p.id);
      publish(p, "port.removed", { id: p.id });
      return reply.code(204).send();
    });

    app.post<{ Params: { id: string } }>("/api/v1/ports/:id/open", async (req, reply) => {
      const a = auth(req, true);
      const p = visible(a, req.params.id);
      if (!p.show_on_phones) throw notFound();
      const value = randomBytes(32).toString("base64url");
      const t = deps.clock.now();
      deps.db().prepare("DELETE FROM port_cookies WHERE expires_ms < ?").run(t);
      deps.db().prepare("INSERT INTO port_cookies (hash, port_id, device_id, expires_ms) VALUES (?, ?, ?, ?)").run(sha256hex(value), p.id, a.device.id, t + COOKIE_TTL_MS);
      reply.header("set-cookie", `${COOKIE_NAME}=${value}; Path=/; Max-Age=${COOKIE_TTL_MS / 1000}; HttpOnly; Secure; SameSite=Lax`);
      return { url: proxyUrl(p.id), proxyUrl: proxyUrl(p.id) };
    });
  }

  // ---- proxy (raw node:http, before Fastify) ----
  function portIdOf(req: IncomingMessage): string | undefined {
    const h = String(req.headers.host ?? "").toLowerCase().replace(/:\d+$/, "");
    if (!h.endsWith(suffix)) return undefined;
    const id = h.slice(0, -suffix.length);
    return /^[a-z0-9-]{1,63}$/.test(id) ? id : "";
  }
  /** Splits the Cookie header into ours and the rest (forwarded). */
  function cookies(req: IncomingMessage): { ours?: string; rest: string } {
    const parts = String(req.headers.cookie ?? "").split(";").map((s) => s.trim()).filter(Boolean);
    let ours: string | undefined;
    const rest: string[] = [];
    for (const c of parts) { if (c.startsWith(COOKIE_NAME + "=")) ours = c.slice(COOKIE_NAME.length + 1); else rest.push(c); }
    return { ours, rest: rest.join("; ") };
  }
  async function check(req: IncomingMessage, id: string): Promise<{ status: number } | { p: PortRow; host: string; cookie: string }> {
    const p = id ? get(id) : undefined;
    if (!p || !p.show_on_phones) return { status: 404 };
    const { ours, rest } = cookies(req);
    if (!ours) return { status: 401 };
    const row = deps.db().prepare(`SELECT c.port_id FROM port_cookies c JOIN devices d ON d.id = c.device_id
      WHERE c.hash = ? AND c.expires_ms > ? AND d.revoked_at IS NULL`).get(sha256hex(ours), deps.clock.now()) as { port_id: string } | undefined;
    if (!row || row.port_id !== p.id) return { status: 401 };
    const host = await targetHost(p.device_id);
    if (!host) return { status: 502 };
    return { p, host, cookie: rest };
  }
  function fwdHeaders(req: IncomingMessage, target: string, cookie: string) {
    const h: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined || k === "cookie" || k === "authorization" || k === "proxy-authorization" || k === "host" || k === "te") continue;
      h[k] = v;
    }
    h.host = target;
    if (cookie) h.cookie = cookie;
    return h;
  }
  const sendStatus = (res: ServerResponse, status: number) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ code: status === 401 ? "unauthorized" : status === 404 ? "not_found" : "bad_gateway", message: http.STATUS_CODES[status] }));
  };

  /** Returns true when the request was for a port host (handled here). */
  function handleRequest(req: IncomingMessage, res: ServerResponse): boolean {
    const id = portIdOf(req);
    if (id === undefined) return false;
    void (async () => {
      let c;
      try { c = await check(req, id); } catch { c = { status: 502 }; }
      if ("status" in c) { req.resume(); sendStatus(res, c.status); return; }
      const mod = c.p.scheme === "https" ? https : http;
      const up = mod.request({ host: c.host, port: c.p.port, method: req.method, path: req.url, headers: fwdHeaders(req, `${c.host}:${c.p.port}`, c.cookie) }, (ur) => {
        res.writeHead(ur.statusCode ?? 502, hostOnlyCookies(ur.headers));
        ur.pipe(res);
      });
      up.on("error", () => { if (!res.headersSent) sendStatus(res, 502); else res.destroy(); });
      req.pipe(up);
    })();
    return true;
  }

  function handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const id = portIdOf(req);
    if (id === undefined) return false;
    socket.on("error", () => {});
    void (async () => {
      let c;
      try { c = await check(req, id); } catch { c = { status: 502 }; }
      if ("status" in c) { refuseUpgrade(socket, c.status); return; }
      const target = c.p.scheme === "https" ? tls.connect(c.p.port, c.host) : net.connect(c.p.port, c.host);
      target.on("error", () => { refuseUpgrade(socket, 502); });
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (const [k, v] of Object.entries(fwdHeaders(req, `${c.host}:${c.p.port}`, c.cookie))) {
        for (const one of Array.isArray(v) ? v : [v]) lines.push(`${k}: ${one}`);
      }
      target.write(lines.join("\r\n") + "\r\n\r\n");
      if (head.length) target.write(head);
      target.pipe(socket);
      socket.pipe(target);
      socket.on("close", () => target.destroy());
      target.on("close", () => socket.destroy());
    })();
    return true;
  }

  return { register, tick, handleRequest, handleUpgrade };
}
