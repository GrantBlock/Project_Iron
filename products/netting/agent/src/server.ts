// SPDX-License-Identifier: Apache-2.0
// Netting Agent (NT10): local API on 127.0.0.1 only, enrolment, credentials, app tokens, forwarding to core with the
// device token, agent link with heartbeats, clip capture and filter. Tokens live only in the credentials adapter;
// dataDir holds the device id, app-token hashes and filter settings, never a token or clip content.
import { createVnc, processVnc, selectVncServer, type VncAdapter } from "./vnc/index";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { ClipStore, meta, type ClipEvent } from "./clips";
import type { FilterSettings } from "./clipFilter";
import { AgentLink } from "./link";
import { gpusFrom } from "./metrics";

export const AGENT_VERSION = "0.1.0";
export const DEFAULT_PORT = 3800;
const HOST = "127.0.0.1";
const MiB = 1048576;

export type CoreState = "unknown" | "reachable" | "unreachable" | "revoked";

export const SOURCE_APPS = [
  "shatter", "collide", "frag", "jolt", "distill", "burst", "hoard", "netting",
  "claude-app", "chatgpt-app", "claude-code", "other-app",
] as const;

export interface CredentialsAdapter {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}
export interface MetricsAdapter {
  cpuPct(): Promise<number>;
  ram(): Promise<{ used: number; total: number }>;
  disks(): Promise<{ mount: string; used: number; total: number }[]>;
  nvidiaSmi(): Promise<string>;
}
export interface ClipboardAdapter { onChange(cb: (e: ClipEvent) => void): () => unknown }
export interface OsAdapter {
  platform: string;
  trustCaRoot(pem: string): Promise<void>;
  approveApp(app: string): Promise<boolean>;
  tailscalePath(): Promise<"direct" | "relayed" | undefined>;
  /** NT11: the PC's tailnet address (VNC binds it only). */
  tailnetAddress?(): Promise<string | undefined>;
}

export interface AgentOptions {
  port?: number;
  coreUrl: string;
  coreTimeoutMs?: number;
  dataDir?: string;
  log?: (line: string) => void;
  adapters?: { credentials?: CredentialsAdapter; metrics?: MetricsAdapter; clipboard?: ClipboardAdapter; os?: OsAdapter; vnc?: VncAdapter };
  heartbeatMs?: number;
  reconnect?: { baseMs: number; maxMs: number };
  maxUnpinned?: number;
  /** Total clip storage cap, default 250 MiB. */
  maxBytes?: number;
  filterSettings?: FilterSettings;
  /** Default on. */
  clipCapture?: boolean;
  /** NT11: VNC on request (default off (A)). */
  allowVnc?: boolean;
}

export interface Agent {
  app: FastifyInstance;
  defaultPort: number;
  limits: { maxUnpinned: number; maxBytes: number };
  collectReport(): Promise<{ cpuPct: number; ram: { used: number; total: number }; gpus: unknown[]; disks: unknown[]; appsRunning: string[] }>;
  listen(): Promise<{ url: string }>;
  close(): Promise<void>;
}

export async function checkCore(coreUrl: string, timeoutMs = 500): Promise<"reachable" | "unreachable"> {
  try {
    const res = await fetch(`${coreUrl}/api/v1/health`, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok ? "reachable" : "unreachable";
  } catch {
    return "unreachable";
  }
}

function memoryCredentials(): CredentialsAdapter {
  const m = new Map<string, string>();
  return { async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); } };
}
const noMetrics: MetricsAdapter = {
  async cpuPct() { return 0; }, async ram() { return { used: 0, total: 0 }; }, async disks() { return []; },
  async nvidiaSmi() { throw new Error("no nvidia-smi"); },
};
const noClipboard: ClipboardAdapter = { onChange() { return () => {}; } };
const defaultOs = (): OsAdapter => ({
  platform: process.platform,
  async trustCaRoot() { throw new Error("no OS trust store adapter"); },
  async approveApp() { return false; }, // (A) no approval UI -> deny
  async tailscalePath() { return undefined; },
});

interface State { deviceId?: string; apps: Record<string, string> }

class HttpError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const HOP = new Set(["host", "connection", "content-length", "authorization", "keep-alive", "transfer-encoding", "upgrade", "proxy-authorization", "te", "trailer",
  // r2 N3: browser context headers never reach core.
  "cookie", "origin", "referer"]);

/**
 * r2 B1: a request path is accepted only when no decoding of it can change its meaning: no `.`/`..` segment, no
 * backslash or NUL, no encoded slash, no empty segment except a trailing one, in any number of percent-decodings.
 * Returns the fully decoded segments, or undefined to refuse (400).
 */
export function checkPath(rawPath: string): string[] | undefined {
  if (!rawPath.startsWith("/")) return undefined;
  const segs = rawPath.slice(1).split("/");
  const out: string[] = [];
  for (let i = 0; i < segs.length; i++) {
    let seg = segs[i];
    if (seg === "" && i !== segs.length - 1) return undefined;
    for (let round = 0; round < 4; round++) {
      if (seg === "." || seg === ".." || /[\\\0/]/.test(seg)) return undefined;
      if (!seg.includes("%")) break;
      let next: string;
      try { next = decodeURIComponent(seg); } catch { return undefined; }
      if (next === seg) break;
      seg = next;
      if (round === 3 && seg.includes("%")) return undefined;
    }
    out.push(seg);
  }
  return out;
}

export function createAgent(opts: AgentOptions): Agent {
  const log = opts.log ?? (() => {});
  const creds = opts.adapters?.credentials ?? memoryCredentials();
  const metrics = opts.adapters?.metrics ?? noMetrics;
  const clipboard = opts.adapters?.clipboard ?? noClipboard;
  const os = opts.adapters?.os ?? defaultOs();
  const vnc = createVnc({ allowed: opts.allowVnc === true, adapter: opts.adapters?.vnc ?? (opts.allowVnc === true ? processVnc(selectVncServer({ platform: os.platform, sessionType: process.env.XDG_SESSION_TYPE })) : undefined), tailnetAddress: async () => os.tailnetAddress?.(), log: (l) => log(l) });
  const coreUrl = opts.coreUrl.replace(/\/$/, "");
  const capture = opts.clipCapture !== false;
  const limits = {
    maxUnpinned: clamp(Math.round(opts.maxUnpinned ?? 10), 5, 15),
    maxBytes: opts.maxBytes ?? 250 * MiB,
  };
  let filter: Required<FilterSettings> = {
    denylist: [], extraPatterns: [], maxBytes: 10 * MiB, ...(opts.filterSettings as object),
  } as Required<FilterSettings>;
  const clips = new ClipStore(limits);
  let state: State = { apps: {} };
  let enrolled = false;
  let revoked = false;
  let unsubscribe: (() => unknown) | undefined;

  const statePath = opts.dataDir ? join(opts.dataDir, "agent-state.json") : undefined;
  const save = () => {
    if (!statePath) return;
    mkdirSync(opts.dataDir!, { recursive: true });
    writeFileSync(statePath + ".tmp", JSON.stringify({ ...state, filter }));
    renameSync(statePath + ".tmp", statePath);
  };
  const load = () => {
    if (!statePath) return;
    try {
      const s = JSON.parse(readFileSync(statePath, "utf8"));
      state = { deviceId: typeof s.deviceId === "string" ? s.deviceId : undefined, apps: s.apps && typeof s.apps === "object" ? s.apps : {} };
      if (s.filter && typeof s.filter === "object") filter = { ...filter, ...s.filter };
    } catch { /* first start */ }
  };

  const collectReport = async () => {
    const [cpuPct, ram, disks, gpus] = await Promise.all([
      metrics.cpuPct().catch(() => 0),
      metrics.ram().catch(() => ({ used: 0, total: 0 })),
      metrics.disks().catch(() => []),
      gpusFrom(() => metrics.nvidiaSmi()),
    ]);
    return { cpuPct, ram, gpus, disks, appsRunning: Object.keys(state.apps) };
  };

  const setRevoked = () => {
    if (revoked) return;
    revoked = true;
    link.stop(true);
    log("core: device token revoked; link and forwarding stopped");
  };

  const link = new AgentLink({
    coreUrl,
    token: () => creds.get("device-token"),
    heartbeatMs: opts.heartbeatMs ?? 60000,
    reconnect: opts.reconnect ?? { baseMs: 1000, maxMs: 60000 },
    log,
    onRevoked: setRevoked,
    onClose: () => void vnc.stopAll(),
    heartbeat: async () => {
      const path = await os.tailscalePath().catch(() => undefined);
      return {
        type: "heartbeat", report: await collectReport(), ...(path ? { path } : {}),
        agentVersion: AGENT_VERSION, capabilities: [...(capture ? ["clip-capture"] : []), ...(vnc.capable() ? ["vnc"] : [])],
      };
    },
    command: async (name, args) => {
      const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
      const v = await vnc.command(name, a);
      if (v) return v;
      if (name === "clips.list") return { ok: true, data: { items: clips.list().map((c) => meta(c, false)) } };
      if (name === "clips.pull") {
        const c = typeof a.clipId === "string" ? clips.get(a.clipId) : undefined;
        if (!c) return { ok: false, error: { code: "not_found", message: "No such clip" } };
        if (c.filter.status !== "clean") return { ok: false, error: { code: "clip_not_clean", message: "Only clean clips can be pulled" } };
        return { ok: true, data: { ...meta(c, false), content: c.content } };
      }
      if (name === "fs.list") return { ok: false, error: { code: "root_not_authorized", message: "Path is not in an authorized root" } };
      return { ok: false, error: { code: "unknown_command", message: "Unknown command" } };
    },
  });

  const app = Fastify({ logger: false });
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
  app.setErrorHandler((err: any, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ code: err.code, message: err.message });
    const status = typeof err.statusCode === "number" && err.statusCode < 500 ? err.statusCode : 500;
    return reply.code(status).send({ code: status === 500 ? "internal" : "bad_request", message: status === 500 ? "Internal error" : "Bad request" });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ code: "not_found", message: "Not found" }));

  // r2 B2/B3/B1: decided before any route handler, body parser or auth.
  let allowedHosts = new Set<string>();
  app.addHook("onRequest", async (req, reply) => {
    const host = req.headers.host;
    if (typeof host !== "string" || !allowedHosts.has(host)) {
      return reply.code(421).send({ code: "misdirected_request", message: "Host must be 127.0.0.1 or localhost on this port" });
    }
    if (req.headers.origin !== undefined) {
      return reply.code(403).send({ code: "origin_refused", message: "Cross-origin requests are not allowed" });
    }
    if (req.method === "OPTIONS") {
      return reply.code(405).send({ code: "method_not_allowed", message: "CORS preflight is not supported" });
    }
    const rawPath = req.url.split("?", 1)[0];
    if (!checkPath(rawPath)) return reply.code(400).send({ code: "bad_path", message: "Path is not allowed" });
  });

  const json = (req: FastifyRequest): Record<string, unknown> => {
    const ct = req.headers["content-type"];
    if (typeof ct !== "string" || !/^application\/json\s*(;|$)/i.test(ct)) throw new HttpError(415, "unsupported_media_type", "Content-Type must be application/json");
    const b = req.body;
    if (!Buffer.isBuffer(b) || b.length === 0) throw new HttpError(400, "bad_request", "JSON body required");
    try {
      const v = JSON.parse(b.toString("utf8"));
      if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
      return v;
    } catch { throw new HttpError(400, "bad_request", "Body must be a JSON object"); }
  };

  const requireApp = async (req: FastifyRequest) => {
    const h = req.headers.authorization;
    const m = typeof h === "string" ? /^Bearer (.+)$/.exec(h) : null;
    if (m) {
      const got = Buffer.from(sha256(m[1]), "hex");
      for (const hash of Object.values(state.apps)) {
        const want = Buffer.from(hash, "hex");
        if (want.length === got.length && timingSafeEqual(want, got)) return;
      }
    }
    throw new HttpError(401, "unauthorized", "Missing or invalid app token");
  };

  app.get("/api/v1/agent/status", async () => ({
    ok: true as const,
    version: AGENT_VERSION,
    enrolled,
    core: (revoked ? "revoked" : link.state === "open" ? "reachable" : await checkCore(coreUrl, opts.coreTimeoutMs)) as CoreState,
  }));

  app.post("/api/v1/agent/enrol", async (req, reply) => {
    const b = json(req);
    if (typeof b.code !== "string" || !b.code || typeof b.name !== "string" || !b.name || (b.trustCa !== undefined && typeof b.trustCa !== "boolean")) {
      throw new HttpError(400, "bad_request", "code and name are required");
    }
    if (enrolled && !revoked) throw new HttpError(409, "already_enrolled", "This PC is already enrolled");
    let res: Response;
    try {
      res = await fetch(coreUrl + "/api/v1/devices/pair", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: b.code, name: b.name, kind: "pc", os: os.platform === "win32" ? "windows" : "linux" }),
      });
    } catch { throw new HttpError(502, "core_unreachable", "Netting core is unreachable"); }
    if (res.status === 401) throw new HttpError(401, "pairing_rejected", "Pairing code was rejected");
    if (!res.ok) throw new HttpError(502, "core_error", `Core answered ${res.status}`);
    const out = (await res.json().catch(() => ({}))) as { deviceId?: unknown; token?: unknown };
    if (typeof out.deviceId !== "string" || typeof out.token !== "string") throw new HttpError(502, "core_error", "Unexpected pairing reply");
    await creds.set("device-token", out.token);
    state.deviceId = out.deviceId;
    const wasRevoked = revoked;
    enrolled = true;
    revoked = false;
    save();
    log(wasRevoked ? "re-enrolled after revoke" : "enrolled");
    if (b.trustCa === true) {
      try {
        const ca = await fetch(coreUrl + "/api/v1/ca");
        if (ca.ok) await os.trustCaRoot(await ca.text());
        log("CA root trusted (consent given)");
      } catch { log("CA root could not be trusted"); }
    }
    link.restart();
    return reply.code(201).send({ deviceId: out.deviceId });
  });

  app.post("/api/v1/agent/apps/register", async (req, reply) => {
    const b = json(req);
    if (typeof b.app !== "string" || !(SOURCE_APPS as readonly string[]).includes(b.app) || (b.version !== undefined && typeof b.version !== "string")) {
      throw new HttpError(400, "bad_request", "app must be a Netting source app");
    }
    if (!enrolled) throw new HttpError(409, "not_enrolled", "Enrol this PC first");
    if (!(await os.approveApp(b.app))) throw new HttpError(403, "not_approved", "Registration was not approved");
    const token = randomBytes(32).toString("base64url");
    await creds.set(`app-token:${b.app}`, token);
    state.apps[b.app] = sha256(token); // replaces any earlier token for this app (A)
    save();
    log(`app registered: ${b.app}`);
    return reply.code(201).send({ token });
  });

  // Clips (local only)
  app.get<{ Querystring: { since?: string; limit?: string; type?: string } }>("/api/v1/agent/clips", { preHandler: requireApp }, async (req) => {
    const limit = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) throw new HttpError(400, "bad_request", "limit must be a positive integer");
    return { items: clips.list({ since: req.query.since, limit, type: req.query.type }).map((c) => meta(c)) };
  });
  app.delete("/api/v1/agent/clips", { preHandler: requireApp }, async (_req, reply) => { clips.clear(); return reply.code(204).send(); });
  app.get<{ Params: { id: string } }>("/api/v1/agent/clips/:id", { preHandler: requireApp }, async (req) => {
    const c = clips.get(req.params.id);
    if (!c) throw new HttpError(404, "not_found", "No such clip");
    return c.filter.status === "clean" ? c : meta(c);
  });
  app.get<{ Params: { id: string } }>("/api/v1/agent/clips/:id/blob", { preHandler: requireApp }, async (req) => {
    const c = clips.get(req.params.id);
    if (!c) throw new HttpError(404, "not_found", "No such clip");
    if (c.filter.status !== "clean") throw new HttpError(403, "clip_not_clean", "Blocked or masked clips have no content");
    throw new HttpError(404, "no_blob", "This clip has no blob");
  });
  app.delete<{ Params: { id: string } }>("/api/v1/agent/clips/:id", { preHandler: requireApp }, async (req, reply) => {
    if (!clips.delete(req.params.id)) throw new HttpError(404, "not_found", "No such clip");
    return reply.code(204).send();
  });

  app.get("/api/v1/agent/settings/filter", { preHandler: requireApp }, async () => filter);
  app.put("/api/v1/agent/settings/filter", { preHandler: requireApp }, async (req) => {
    const b = json(req);
    const next = { ...filter };
    if (b.denylist !== undefined) {
      if (!Array.isArray(b.denylist) || !b.denylist.every((d) => typeof d === "string")) throw new HttpError(400, "bad_request", "denylist must be strings");
      next.denylist = b.denylist as string[];
    }
    if (b.extraPatterns !== undefined) {
      if (!Array.isArray(b.extraPatterns) || !b.extraPatterns.every((p: any) => p && typeof p.id === "string" && typeof p.pattern === "string")) {
        throw new HttpError(400, "bad_request", "extraPatterns must be { id, pattern }");
      }
      next.extraPatterns = (b.extraPatterns as { id: string; pattern: string }[]).map((p) => ({ id: p.id, pattern: p.pattern }));
    }
    if (b.maxBytes !== undefined) {
      if (typeof b.maxBytes !== "number" || !(b.maxBytes > 0)) throw new HttpError(400, "bad_request", "maxBytes must be a positive number");
      next.maxBytes = b.maxBytes;
    }
    filter = next;
    save();
    return filter;
  });

  // Unknown /agent/* paths: authenticated, then 404, never forwarded.
  app.all("/api/v1/agent/*", { preHandler: requireApp }, async () => { throw new HttpError(404, "not_found", "Not found"); });

  // Everything else under /api/v1 goes to core with the device token in place of the app token.
  app.all("/api/v1/*", { preHandler: requireApp }, async (req: FastifyRequest, reply: FastifyReply) => {
    if (revoked) throw new HttpError(401, "core_revoked", "This PC's device token was revoked; enrol again");
    if (!enrolled) throw new HttpError(409, "not_enrolled", "Enrol this PC first");
    const token = await creds.get("device-token");
    if (!token) throw new HttpError(409, "not_enrolled", "Enrol this PC first");
    // r2 B1: only /api/v1/<not agent>/... in a spelling that no decoding changes; the target must stay on core.
    const q = req.url.indexOf("?");
    const rawPath = q < 0 ? req.url : req.url.slice(0, q);
    const segs = checkPath(rawPath);
    if (!segs || segs[0] !== "api" || segs[1] !== "v1" || segs.length < 3 || segs[2] === "") throw new HttpError(400, "bad_path", "Path is not allowed");
    if (segs[2].toLowerCase() === "agent") throw new HttpError(404, "not_found", "Not found");
    const target = new URL(req.url, coreUrl + "/");
    if (target.origin !== new URL(coreUrl).origin || target.pathname !== rawPath) throw new HttpError(400, "bad_path", "Path is not allowed");
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (HOP.has(k) || v === undefined) continue;
      headers[k] = Array.isArray(v) ? v.join(", ") : v;
    }
    headers.authorization = `Bearer ${token}`;
    const body = Buffer.isBuffer(req.body) && req.body.length > 0 && req.method !== "GET" && req.method !== "HEAD" ? new Uint8Array(req.body) : undefined;
    let res: Response;
    try {
      res = await fetch(coreUrl + req.url, { method: req.method, headers, body, redirect: "manual" });
    } catch { throw new HttpError(502, "core_unreachable", "Netting core is unreachable"); }
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      throw new HttpError(502, "core_redirect", "Core answered with a redirect; not followed"); // r2 N2
    }
    if (res.status === 401) setRevoked();
    const buf = Buffer.from(await res.arrayBuffer());
    reply.code(res.status);
    for (const h of ["content-type", "etag", "location", "cache-control"]) {
      const v = res.headers.get(h);
      if (v) reply.header(h, v);
    }
    return reply.send(buf);
  });

  return {
    app,
    defaultPort: DEFAULT_PORT,
    limits,
    collectReport,
    async listen() {
      load();
      enrolled = Boolean(state.deviceId) && Boolean(await creds.get("device-token"));
      if (capture) {
        unsubscribe = clipboard.onChange((e) => {
          if (!enrolled) return; // nothing is captured before enrolment (A)
          try { clips.capture(e, state.deviceId!, filter); } catch { log("clip capture failed"); }
        });
      }
      await app.listen({ host: HOST, port: opts.port ?? DEFAULT_PORT });
      const addr = app.server.address();
      const port = typeof addr === "object" && addr ? addr.port : opts.port;
      allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
      if (enrolled) link.start();
      return { url: `http://${HOST}:${port}` };
    },
    async close() {
      unsubscribe?.();
      unsubscribe = undefined;
      link.stop();
      await app.close();
    },
  };
}
