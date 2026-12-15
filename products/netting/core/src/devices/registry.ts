// SPDX-License-Identifier: AGPL-3.0-only
// Device registry (SPEC 2.2, 3.2, 4; TEST-CONTRACT NT04): Headscale presence merged with the
// Agent link (WebSocket), figures and 7-day history, watch cadence, authorized roots and
// relayed folder browsing. The zod bodies move to @netting/api with the identity ones.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import websocket from "@fastify/websocket";
import type { WebSocket } from "ws";
import { z } from "zod";
import { HttpError, type Clock, type Scope } from "../identity";
import type { PublishInput } from "../events";
import type { HeadscaleAdapter, HeadscaleNode } from "../adapters/headscale";
import { isCleanAbsolute, normalize, within } from "./paths";

const DAY_MS = 86_400_000;
export const REPORT_RETENTION_MS = 7 * DAY_MS;
/** NR6-3 (A): at most one accepted heartbeat per device per 5 s; the 7-day prune runs at most every 10 min. */
export const HEARTBEAT_MIN_INTERVAL_MS = 5_000;
export const REPORT_PRUNE_EVERY_MS = 10 * 60_000;
export const CADENCE_WATCHED_MS = 10_000;
export const CADENCE_IDLE_MS = 60_000;
export const RELAY_TIMEOUT_MS = 10_000; // (A)
const MAX_FRAME_BYTES = 1_048_576; // (A)
const CLOSE_REVOKED = 4401, CLOSE_REPLACED = 4409, CLOSE_SHUTDOWN = 1001;

/** NT04 tables, created on listen next to the NT03/NT05 ones (kept here to stay out of db.ts). */
export function migrateDevices(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS device_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL, at_ms INTEGER NOT NULL, body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS device_reports_device_at ON device_reports (device_id, at_ms);
    CREATE TABLE IF NOT EXISTS device_agent (
      device_id TEXT PRIMARY KEY, path TEXT, agent_version TEXT, capabilities TEXT,
      last_heartbeat TEXT, last_report TEXT);
    CREATE TABLE IF NOT EXISTS device_roots (
      device_id TEXT NOT NULL, pos INTEGER NOT NULL, path TEXT NOT NULL, access TEXT NOT NULL, label TEXT NOT NULL,
      PRIMARY KEY (device_id, pos));
  `);
}

const CAPABILITIES = ["vnc", "clip-capture", "app-launch", "window-stream", "ai-workload"] as const;
const num = z.number().finite().nonnegative();
const reportSchema = z.object({
  cpuPct: num,
  ram: z.object({ used: num, total: num }),
  gpus: z.array(z.object({ name: z.string().max(200), utilPct: num, vramUsed: num, vramTotal: num })).max(16),
  disks: z.array(z.object({ mount: z.string().max(1000), used: num, total: num })).max(64),
  appsRunning: z.array(z.object({ app: z.string().max(100), version: z.string().max(100), running: z.boolean() })).max(64),
});
const upFrame = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("heartbeat"), report: reportSchema,
    path: z.enum(["direct", "relayed"]).optional(), agentVersion: z.string().min(1).max(100).optional(),
    capabilities: z.array(z.enum(CAPABILITIES)).max(CAPABILITIES.length).optional(),
  }),
  z.object({
    type: z.literal("result"), id: z.string().min(1).max(100), ok: z.boolean(), data: z.unknown().optional(),
    error: z.object({ code: z.string().max(100), message: z.string().max(1000) }).optional(),
  }),
]);
const rootsBody = z.object({
  roots: z.array(z.object({
    path: z.string().min(1).max(4096), access: z.enum(["read", "read-write"]), label: z.string().max(200),
  })).max(100),
});
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

interface DeviceRow {
  id: string; user_id: string; name: string; kind: string; os: string; headscale_node_id: string;
  tags: string; capabilities: string; scopes: string; paired_at: string; revoked_at: string | null;
}
interface AgentRow {
  device_id: string; path: string | null; agent_version: string | null; capabilities: string | null;
  last_heartbeat: string | null; last_report: string | null;
}
interface Link { deviceId: string; userId: string; socket: WebSocket; cadence: number; announced: boolean }
export type RelayResult = { ok: true; data: unknown } | { ok: false; error?: { code: string; message: string } };
interface Pending { link: Link; done(r: RelayResult | HttpError): void }

const unauthorized = () => new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
const forbidden = (m = "This device lacks the scope or role for this call") => new HttpError(403, "forbidden", m);
const notFound = () => new HttpError(404, "not_found", "Node not found");
const badRequest = (m: string) => new HttpError(400, "bad_request", m);

export interface DevicesDeps {
  db: () => DatabaseSync;
  clock: Clock;
  headscale: HeadscaleAdapter;
  publish(e: PublishInput): unknown;
  relayTimeoutMs?: number;
}

export function createDevices(deps: DevicesDeps) {
  const relayTimeoutMs = deps.relayTimeoutMs ?? RELAY_TIMEOUT_MS;
  const links = new Map<string, Link>();
  const watchers = new Map<string, number>();
  const pending = new Map<string, Pending>();
  let closing = false;

  // ---- auth helpers (same rules as identity.ts) ----
  const ctx = (req: FastifyRequest) => { if (!req.auth) throw unauthorized(); return req.auth; };
  function need(req: FastifyRequest, scope: Scope) {
    const a = ctx(req);
    if (!a.scopes.includes(scope)) throw forbidden();
    return a;
  }
  type Auth = ReturnType<typeof ctx>;
  const isAdmin = (a: Auth) => a.user.role === "admin" && a.scopes.includes("admin");
  const getDevice = (id: string) =>
    deps.db().prepare("SELECT * FROM devices WHERE id = ? AND revoked_at IS NULL").get(id) as DeviceRow | undefined;
  /** (A) a node is visible to its owner's tokens and to admins; others get 404. */
  function visibleDevice(a: Auth, id: string): DeviceRow {
    const d = getDevice(id);
    if (!d || (d.user_id !== a.user.id && !isAdmin(a))) throw notFound();
    return d;
  }

  // ---- presence ----
  async function hsNodes(): Promise<Map<string, HeadscaleNode>> {
    let nodes: HeadscaleNode[] = [];
    try { nodes = (await deps.headscale.listNodes?.()) ?? []; } catch { /* (A) Headscale down: link only */ }
    return new Map(nodes.map((n) => [n.id, n]));
  }

  function nodeJson(d: DeviceRow, hs: Map<string, HeadscaleNode>) {
    const node = hs.get(d.headscale_node_id);
    const agent = deps.db().prepare("SELECT * FROM device_agent WHERE device_id = ?").get(d.id) as AgentRow | undefined;
    const seen = [node?.lastSeen, agent?.last_heartbeat].filter((x): x is string => !!x).sort();
    const report = agent?.last_report ? JSON.parse(agent.last_report) : undefined;
    return {
      id: d.id, userId: d.user_id, name: d.name, kind: d.kind, os: d.os, headscaleNodeId: d.headscale_node_id,
      tags: node ? node.tags : (JSON.parse(d.tags) as string[]),
      online: !!node?.online || links.has(d.id),
      lastSeen: seen.length ? seen[seen.length - 1] : d.paired_at, // (A) never seen: pairing time
      ...(agent?.path ? { path: agent.path } : {}),
      ...(agent?.agent_version ? { agentVersion: agent.agent_version } : {}),
      capabilities: JSON.parse(agent?.capabilities ?? d.capabilities) as string[],
      scopes: JSON.parse(d.scopes) as Scope[], pairedAt: d.paired_at,
      ...(report ? { report } : {}),
    };
  }

  function publishStatus(link: Link, online: boolean) {
    if (closing) return;
    try {
      deps.publish({
        topic: "devices", type: "device.status", userId: link.userId,
        subject: { kind: "device", id: link.deviceId },
        payload: { online, lastSeen: new Date(deps.clock.now()).toISOString() },
      });
    } catch { /* db closed during shutdown */ }
  }

  // ---- cadence ----
  const send = (link: Link, f: unknown) => { if (link.socket.readyState === 1) link.socket.send(JSON.stringify(f)); };
  function sendCadence(link: Link, force = false) {
    const everyMs = (watchers.get(link.deviceId) ?? 0) > 0 ? CADENCE_WATCHED_MS : CADENCE_IDLE_MS;
    if (!force && link.cadence === everyMs) return;
    link.cadence = everyMs;
    send(link, { type: "cadence", everyMs });
  }

  /** NT05 hook: an SSE stream with `?watch=<nodeId>`. Counts only nodes the stream's user may see (A). */
  function watch(nodeId: string, who: { userId: string }): (() => void) | undefined {
    if (closing) return undefined;
    const d = getDevice(nodeId);
    if (!d) return undefined;
    if (d.user_id !== who.userId) {
      const u = deps.db().prepare("SELECT role FROM users WHERE id = ?").get(who.userId) as { role: string } | undefined;
      if (u?.role !== "admin") return undefined;
    }
    watchers.set(nodeId, (watchers.get(nodeId) ?? 0) + 1);
    const l = links.get(nodeId);
    if (l) sendCadence(l);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const n = (watchers.get(nodeId) ?? 1) - 1;
      if (n <= 0) watchers.delete(nodeId); else watchers.set(nodeId, n);
      const cur = links.get(nodeId);
      if (cur) sendCadence(cur);
    };
  }

  // ---- agent link ----
  /** NR6-3: last accepted heartbeat per device (core clock) and when the 7-day prune last ran. */
  const lastBeat = new Map<string, number>();
  let lastPrune: number | undefined;
  function heartbeat(link: Link, f: Extract<z.infer<typeof upFrame>, { type: "heartbeat" }>) {
    const now = deps.clock.now();
    const prev = lastBeat.get(link.deviceId);
    if (prev !== undefined && now - prev < HEARTBEAT_MIN_INTERVAL_MS) {
      send(link, { type: "error", code: "rate_limited", status: 429, message: "Too many heartbeats" });
      return;
    }
    const db = deps.db();
    const at = new Date(now).toISOString();
    const rep = { deviceId: link.deviceId, at, ...f.report };
    if (lastPrune === undefined || now - lastPrune >= REPORT_PRUNE_EVERY_MS) {
      db.prepare("DELETE FROM device_reports WHERE at_ms < ?").run(now - REPORT_RETENTION_MS);
      lastPrune = now;
    }
    db.prepare("INSERT INTO device_reports (device_id, at_ms, body) VALUES (?, ?, ?)").run(link.deviceId, now, JSON.stringify(rep));
    db.prepare(`INSERT INTO device_agent (device_id, path, agent_version, capabilities, last_heartbeat, last_report)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(device_id) DO UPDATE SET path = COALESCE(excluded.path, path),
        agent_version = COALESCE(excluded.agent_version, agent_version),
        capabilities = COALESCE(excluded.capabilities, capabilities),
        last_heartbeat = excluded.last_heartbeat, last_report = excluded.last_report`)
      .run(link.deviceId, f.path ?? null, f.agentVersion ?? null, f.capabilities ? JSON.stringify(f.capabilities) : null, at, JSON.stringify(rep));
    lastBeat.set(link.deviceId, now);
    if (!link.announced) {
      link.announced = true;
      publishStatus(link, true);
    }
  }

  function onLink(socket: WebSocket, req: FastifyRequest) {
    const a = ctx(req);
    const link: Link = { deviceId: a.device.id, userId: a.user.id, socket, cadence: 0, announced: false };
    const old = links.get(link.deviceId);
    links.set(link.deviceId, link);
    if (old) old.socket.close(CLOSE_REPLACED, "replaced");
    sendCadence(link, true);

    socket.on("message", (raw: Buffer, isBinary: boolean) => {
      let f: z.infer<typeof upFrame>;
      try {
        if (isBinary) throw new Error("binary");
        const r = upFrame.safeParse(JSON.parse(raw.toString("utf8")));
        if (!r.success) throw new Error("shape");
        f = r.data;
      } catch {
        send(link, { type: "error", code: "bad_frame", message: "Unrecognised frame" });
        return;
      }
      if (f.type === "heartbeat") {
        try { heartbeat(link, f); } catch { /* db closed during shutdown */ }
        return;
      }
      const p = pending.get(f.id);
      if (!p || p.link !== link) return; // unknown or another link's id: ignore
      pending.delete(f.id);
      p.done(f.ok ? { ok: true, data: f.data } : { ok: false, error: f.error });
    });

    socket.on("close", () => {
      for (const [id, p] of pending) {
        if (p.link !== link) continue;
        pending.delete(id);
        p.done(new HttpError(503, "agent_offline", "The Agent link closed before it answered"));
      }
      if (links.get(link.deviceId) !== link) return; // replaced by a newer link
      links.delete(link.deviceId);
      if (closing) return;
      const d = getDevice(link.deviceId);
      void hsNodes().then((hs) => {
        const node = d ? hs.get(d.headscale_node_id) : undefined;
        if (!links.has(link.deviceId)) publishStatus(link, !!node?.online);
      });
    });
    socket.on("error", () => { /* close follows */ });
  }

  function relay(deviceId: string, name: string, args: unknown): Promise<RelayResult> {
    const link = links.get(deviceId);
    if (!link || link.socket.readyState !== 1) {
      return Promise.reject(new HttpError(503, "agent_offline", "The Agent on that node is not connected"));
    }
    const id = randomUUID();
    return new Promise<RelayResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new HttpError(504, "agent_timeout", "The Agent did not answer in time"));
      }, relayTimeoutMs);
      pending.set(id, {
        link,
        done: (r) => { clearTimeout(timer); if (r instanceof HttpError) reject(r); else resolve(r); },
      });
      send(link, { type: "command", id, name, args });
    });
  }
  const agentError = (r: RelayResult) =>
    new HttpError(502, "agent_error", (!r.ok && r.error?.message) || "The Agent could not do that");

  /** Shared checks for fs/list and fs/file (TEST-CONTRACT NT04 order). */
  function fsTarget(req: FastifyRequest<{ Params: { id: string }; Querystring: { path?: string } }>): { d: DeviceRow; path: string } {
    const a = need(req, "files:read");
    const p = req.query.path;
    if (typeof p !== "string" || p.length === 0) throw badRequest("path is required");
    const d = visibleDevice(a, req.params.id);
    if (!isCleanAbsolute(p)) throw badRequest("path must be absolute with no . or .. segments");
    const path = normalize(p);
    const roots = deps.db().prepare("SELECT path FROM device_roots WHERE device_id = ?").all(d.id) as Array<{ path: string }>;
    if (!roots.some((r) => within(r.path, path))) throw new HttpError(403, "outside_roots", "Path is outside the node's authorized roots");
    return { d, path };
  }

  function register(app: FastifyInstance) {
    app.register(websocket, { options: { maxPayload: MAX_FRAME_BYTES } });
    // A refused upgrade (e.g. the identity hook's 401 runs before the plugin marks the request)
    // leaves the raw socket open after the HTTP answer; drop it so clients and close() don't wait.
    app.addHook("onResponse", async (req, reply) => {
      if (reply.statusCode >= 400 && String(req.headers.upgrade ?? "").toLowerCase() === "websocket") req.raw.socket?.destroy();
    });
    app.register(async (inst) => {
      inst.get("/api/v1/agent-link", {
        websocket: true,
        // Runs before the upgrade, so refusals are plain HTTP (401 comes from the identity hook).
        preHandler: async (req) => {
          const a = ctx(req);
          if (a.device.kind !== "pc" && a.device.kind !== "host") throw forbidden("Only an Agent device may open the link");
        },
      }, (socket, req) => onLink(socket as unknown as WebSocket, req));
    });

    app.get("/api/v1/nodes", async (req) => {
      const a = need(req, "status");
      const db = deps.db();
      const rows = (isAdmin(a)
        ? db.prepare("SELECT * FROM devices WHERE revoked_at IS NULL ORDER BY paired_at, id").all()
        : db.prepare("SELECT * FROM devices WHERE revoked_at IS NULL AND user_id = ? ORDER BY paired_at, id").all(a.user.id)) as unknown as DeviceRow[];
      const hs = await hsNodes();
      return { items: rows.map((d) => nodeJson(d, hs)) };
    });

    app.get<{ Params: { id: string } }>("/api/v1/nodes/:id", async (req) => {
      const d = visibleDevice(need(req, "status"), req.params.id);
      return nodeJson(d, await hsNodes());
    });

    app.get<{ Params: { id: string }; Querystring: { from?: string; to?: string } }>("/api/v1/nodes/:id/reports", async (req) => {
      const a = need(req, "status");
      const time = (v: string | undefined, dflt: number) => {
        if (v === undefined) return dflt;
        const t = ISO_RE.test(v) ? Date.parse(v) : NaN;
        if (!Number.isFinite(t)) throw badRequest("from and to must be ISO 8601 times");
        return t;
      };
      const from = time(req.query.from, -Infinity), to = time(req.query.to, Infinity);
      const d = visibleDevice(a, req.params.id);
      const lo = Math.max(from, deps.clock.now() - REPORT_RETENTION_MS);
      const rows = deps.db().prepare("SELECT body, at_ms FROM device_reports WHERE device_id = ? ORDER BY at_ms, id")
        .all(d.id) as Array<{ body: string; at_ms: number }>;
      return { items: rows.filter((r) => r.at_ms >= lo && r.at_ms <= to).map((r) => JSON.parse(r.body)) };
    });

    const rootsOf = (id: string) =>
      (deps.db().prepare("SELECT path, access, label FROM device_roots WHERE device_id = ? ORDER BY pos").all(id) as Array<{ path: string; access: string; label: string }>)
        .map((r) => ({ deviceId: id, path: r.path, access: r.access, label: r.label }));

    app.get<{ Params: { id: string } }>("/api/v1/nodes/:id/roots", async (req) => {
      const d = visibleDevice(need(req, "status"), req.params.id);
      return { roots: rootsOf(d.id) };
    });

    app.put<{ Params: { id: string } }>("/api/v1/nodes/:id/roots", async (req) => {
      const a = need(req, "status");
      const d = getDevice(req.params.id);
      if (!d) throw notFound();
      if (d.user_id !== a.user.id && !isAdmin(a)) throw forbidden("Only the node's owner or an admin may set its roots");
      const r = rootsBody.safeParse(req.body);
      if (!r.success) throw badRequest("Invalid request body");
      for (const root of r.data.roots) if (!isCleanAbsolute(root.path)) throw badRequest("Root paths must be absolute with no . or .. segments");
      const db = deps.db();
      db.exec("BEGIN");
      try {
        db.prepare("DELETE FROM device_roots WHERE device_id = ?").run(d.id);
        const ins = db.prepare("INSERT INTO device_roots (device_id, pos, path, access, label) VALUES (?, ?, ?, ?, ?)");
        r.data.roots.forEach((root, i) => ins.run(d.id, i, normalize(root.path), root.access, root.label));
        db.exec("COMMIT");
      } catch (e) { db.exec("ROLLBACK"); throw e; }
      return { roots: rootsOf(d.id) };
    });

    app.get<{ Params: { id: string }; Querystring: { path?: string } }>("/api/v1/nodes/:id/fs/list", async (req) => {
      const { d, path } = fsTarget(req);
      const r = await relay(d.id, "fs.list", { path });
      if (!r.ok || typeof r.data !== "object" || r.data === null) throw agentError(r);
      return r.data;
    });

    // (A) fs.read answers { contentBase64, mime? }; core returns the bytes. Not tested in NT04.
    app.get<{ Params: { id: string }; Querystring: { path?: string } }>("/api/v1/nodes/:id/fs/file", async (req, reply: FastifyReply) => {
      const { d, path } = fsTarget(req);
      const r = await relay(d.id, "fs.read", { path });
      const data = r.ok ? (r.data as { contentBase64?: unknown; mime?: unknown } | null) : null;
      if (!data || typeof data.contentBase64 !== "string") throw agentError(r);
      const mime = typeof data.mime === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(data.mime) ? data.mime : "application/octet-stream";
      // NR6-1: never rendered inline, whatever mime the Agent names.
      return reply.type(mime).header("x-content-type-options", "nosniff").header("content-disposition", "attachment")
        .send(Buffer.from(data.contentBase64, "base64"));
    });

    app.addHook("preClose", async () => shutdown());
  }

  /** Close a revoked device's link (NT03 revoke). */
  function closeDevice(deviceId: string) {
    links.get(deviceId)?.socket.close(CLOSE_REVOKED, "revoked");
  }

  function shutdown() {
    closing = true;
    for (const [id, p] of pending) { pending.delete(id); p.done(new HttpError(503, "agent_offline", "Core is shutting down")); }
    for (const l of links.values()) l.socket.close(CLOSE_SHUTDOWN, "shutdown");
    links.clear();
    watchers.clear();
  }

  return { register, watch, closeDevice, relay };
}

export type Devices = ReturnType<typeof createDevices>;
