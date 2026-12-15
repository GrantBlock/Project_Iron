// SPDX-License-Identifier: AGPL-3.0-only
// Remote sessions (SPEC 2.9, 3.2 Remote, 4 RemoteSession; TEST-CONTRACT NT11): VNC on request through the
// Agent link with a one-time password, a websockify bridge per session, single-use expiring tickets stored
// as SHA-256 hashes, 30 min idle stop, revoke ends sessions, remote.session.updated events.
// (A) Sessions live in memory: a core restart drops every bridge, so nothing would survive it anyway.
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { WebSocketServer, type WebSocket } from "ws";
import { z } from "zod";
import { HttpError, sha256hex, type Clock } from "../identity";
import type { PublishInput } from "../events";
import type { RelayResult } from "../devices/registry";
import type { Bridge, WebsockifyAdapter } from "./websockify";
import { refuseUpgrade } from "./raw";
import { targetCheck, type TargetCheck } from "./targets";

export const TICKET_TTL_MS = 60_000;
export const IDLE_MS = 30 * 60_000;
const MODES = ["view-only", "control"] as const;
type Mode = (typeof MODES)[number];
type State = "starting" | "live" | "ended" | "failed";
type EndReason = "user" | "idle" | "revoked" | "error";

interface Session {
  id: string; deviceId: string; ownerId: string; userId: string; clientDeviceId: string; mode: Mode; state: State;
  startedAt: number; endedAt?: number; endReason?: EndReason; ticketHash: string; ticketUsed: boolean;
  lastActivity: number; bridge?: Bridge; sockets: Set<WebSocket>;
}

const createBody = z.object({ deviceId: z.string().min(1).max(200), mode: z.enum(MODES).optional() });
const modeBody = z.object({ mode: z.enum(MODES) });
const unauthorized = () => new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
const forbidden = (m = "This device lacks the scope or role for this call") => new HttpError(403, "forbidden", m);
const notFound = (m = "Remote session not found") => new HttpError(404, "not_found", m);
const badRequest = (m: string) => new HttpError(400, "bad_request", m);
const agentFailed = (m = "The Agent could not start VNC") => new HttpError(502, "agent_error", m);

/** A bind the core accepts from the Agent: a tailnet address only (SPEC 2.9; r2 B1), never a wildcard or hostname. */
export function acceptableTarget(d: unknown, allowed: TargetCheck = targetCheck()): { host: string; port: number } | undefined {
  if (!d || typeof d !== "object") return undefined;
  const { host, port } = d as { host?: unknown; port?: unknown };
  if (typeof host !== "string" || !allowed(host)) return undefined;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) return undefined;
  return { host, port };
}

export interface RemoteDeps {
  db: () => DatabaseSync;
  clock: Clock;
  publish(e: PublishInput): unknown;
  relay(deviceId: string, name: string, args: unknown): Promise<RelayResult>;
  websockify: WebsockifyAdapter;
  /** r2 B1: which hosts the bridge may target (default tailnet only). */
  targetAllowed?: TargetCheck;
}

export function createRemote(deps: RemoteDeps) {
  const sessions = new Map<string, Session>();
  const wss = new WebSocketServer({ noServer: true, handleProtocols: (p) => (p.has("binary") ? "binary" : false) });
  const now = () => deps.clock.now();
  const iso = (t: number) => new Date(t).toISOString();

  function auth(req: FastifyRequest) {
    const a = req.auth;
    if (!a) throw unauthorized();
    if (!a.scopes.includes("remote")) throw forbidden();
    return a;
  }
  type Auth = ReturnType<typeof auth>;
  const isAdmin = (a: Auth) => a.user.role === "admin" && a.scopes.includes("admin");
  const visible = (a: Auth, s: Session) => isAdmin(a) || s.userId === a.user.id || s.ownerId === a.user.id;
  const mayControl = (a: Auth, ownerId: string) => isAdmin(a) || ownerId === a.user.id;

  function json(s: Session) {
    return {
      id: s.id, deviceId: s.deviceId, userId: s.userId, protocol: "vnc" as const, mode: s.mode, state: s.state,
      startedAt: iso(s.startedAt), ticketExpiresAt: iso(s.startedAt + TICKET_TTL_MS),
      ...(s.endedAt !== undefined ? { endedAt: iso(s.endedAt) } : {}),
      ...(s.endReason ? { endReason: s.endReason } : {}),
    };
  }
  function publish(s: Session) {
    const payload = { id: s.id, deviceId: s.deviceId, mode: s.mode, state: s.state, ...(s.endReason ? { endReason: s.endReason } : {}) };
    const users = new Set([s.userId, s.ownerId]);
    for (const userId of users) {
      try { deps.publish({ topic: "remote", type: "remote.session.updated", userId, subject: { kind: "remote-session", id: s.id }, payload }); }
      catch { /* db closed during shutdown */ }
    }
  }

  async function end(s: Session, reason: EndReason, state: State = "ended") {
    if (s.state === "ended" || s.state === "failed") return;
    s.state = state;
    s.endReason = reason;
    s.endedAt = now();
    for (const ws of s.sockets) { try { ws.close(1000, "session ended"); } catch { /* */ } }
    const bridge = s.bridge;
    s.bridge = undefined;
    publish(s);
    await bridge?.stop().catch(() => undefined);
    await deps.relay(s.deviceId, "vnc.stop", { sessionId: s.id }).catch(() => undefined);
  }

  function tick() {
    const t = now();
    for (const s of sessions.values()) {
      if ((s.state === "live" || s.state === "starting") && t - s.lastActivity >= IDLE_MS) void end(s, "idle");
    }
  }

  function onRevoke(deviceId: string) {
    for (const s of sessions.values()) if (s.deviceId === deviceId || s.clientDeviceId === deviceId) void end(s, "revoked");
  }

  /** Raw upgrade handler for /api/v1/remote/sessions/{id}/ws?ticket= (ticket auth, no bearer token). */
  function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const u = new URL(req.url ?? "/", "http://x");
    const m = /^\/api\/v1\/remote\/sessions\/([^/]+)\/ws$/.exec(u.pathname);
    if (!m) return false;
    const s = sessions.get(decodeURIComponent(m[1]));
    if (!s) { refuseUpgrade(socket, 404); return true; }
    const ticket = u.searchParams.get("ticket") ?? "";
    const a = Buffer.from(sha256hex(ticket), "hex"), b = Buffer.from(s.ticketHash, "hex");
    const ok = ticket.length > 0 && timingSafeEqual(a, b) && !s.ticketUsed && s.state === "live" && !!s.bridge
      && now() - s.startedAt <= TICKET_TTL_MS;
    if (!ok) { refuseUpgrade(socket, 401); return true; }
    s.ticketUsed = true;
    const bridge = s.bridge!;
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (s.state !== "live") { ws.close(1000, "session ended"); return; }
      s.sockets.add(ws);
      s.lastActivity = now();
      bridge.attach(ws, {
        onActivity: () => { s.lastActivity = now(); },
        onClose: () => { s.sockets.delete(ws); void end(s, "user"); },
      });
    });
    return true;
  }

  function register(app: FastifyInstance) {
    app.post("/api/v1/remote/sessions", async (req, reply) => {
      const a = auth(req);
      const r = createBody.safeParse(req.body);
      if (!r.success) throw badRequest("deviceId is required; mode is view-only or control");
      const mode: Mode = r.data.mode ?? "view-only";
      const d = deps.db().prepare("SELECT id, user_id, kind FROM devices WHERE id = ? AND revoked_at IS NULL").get(r.data.deviceId) as
        { id: string; user_id: string; kind: string } | undefined;
      if (!d) throw notFound("Node not found");
      if (mode === "control" && !mayControl(a, d.user_id)) throw forbidden("Control is for the node's owner or an admin");
      const ticket = randomBytes(32).toString("base64url");
      const password = randomBytes(12).toString("base64url");
      const t = now();
      const s: Session = {
        id: randomUUID(), deviceId: d.id, ownerId: d.user_id, userId: a.user.id, clientDeviceId: a.device.id, mode, state: "starting",
        startedAt: t, ticketHash: sha256hex(ticket), ticketUsed: false, lastActivity: t, sockets: new Set(),
      };
      let res: RelayResult;
      try {
        res = await deps.relay(d.id, "vnc.start", { sessionId: s.id, mode, password });
      } catch (e) {
        throw e instanceof HttpError ? e : agentFailed();
      }
      sessions.set(s.id, s);
      const target = res.ok ? acceptableTarget(res.data, deps.targetAllowed) : undefined;
      if (!target) {
        s.state = "failed"; s.endReason = "error"; s.endedAt = now();
        publish(s);
        if (res.ok) void deps.relay(d.id, "vnc.stop", { sessionId: s.id }).catch(() => undefined);
        throw agentFailed(res.ok ? "The Agent answered with a wildcard or invalid bind" : undefined);
      }
      try {
        s.bridge = await deps.websockify.start(s.id, target);
      } catch {
        s.state = "failed"; s.endReason = "error"; s.endedAt = now();
        publish(s);
        void deps.relay(d.id, "vnc.stop", { sessionId: s.id }).catch(() => undefined);
        throw agentFailed("websockify could not start");
      }
      s.state = "live";
      publish(s);
      // Planner (A) r2: the one-time VNC password goes to the requesting client once, here; never stored, listed or logged.
      return reply.code(201).send({ ...json(s), ticket, vncPassword: password, wsPath: `/api/v1/remote/sessions/${s.id}/ws` });
    });

    app.get("/api/v1/remote/sessions", async (req) => {
      const a = auth(req);
      return { items: [...sessions.values()].filter((s) => visible(a, s)).sort((x, y) => x.startedAt - y.startedAt).map(json) };
    });

    app.post<{ Params: { id: string } }>("/api/v1/remote/sessions/:id/mode", async (req) => {
      const a = auth(req);
      const s = sessions.get(req.params.id);
      if (!s || !visible(a, s)) throw notFound();
      const r = modeBody.safeParse(req.body);
      if (!r.success) throw badRequest("mode is view-only or control");
      if (r.data.mode === "control" && !mayControl(a, s.ownerId)) throw forbidden("Control is for the node's owner or an admin");
      if (s.state !== "live") throw new HttpError(409, "conflict", "The session is not live");
      const res = await deps.relay(s.deviceId, "vnc.mode", { sessionId: s.id, mode: r.data.mode });
      if (!res.ok) throw agentFailed("The Agent could not change the mode");
      s.mode = r.data.mode;
      publish(s);
      return json(s);
    });

    app.delete<{ Params: { id: string } }>("/api/v1/remote/sessions/:id", async (req, reply) => {
      const a = auth(req);
      const s = sessions.get(req.params.id);
      if (!s || !visible(a, s) || s.state === "ended" || s.state === "failed") throw notFound();
      await end(s, "user");
      return reply.code(204).send();
    });
  }

  async function shutdown() {
    for (const s of sessions.values()) {
      for (const ws of s.sockets) ws.terminate();
      await s.bridge?.stop().catch(() => undefined);
    }
    wss.close();
  }

  return { register, upgrade, tick, onRevoke, shutdown };
}
