// SPDX-License-Identifier: AGPL-3.0-only
// Fake Netting core server (B02): plain node:http, serves the fixture under /api (SPEC "Netting core APIs", ISSUES row 3).
// Test controls under /__test (no token). See CONTRACT-B02.md.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { INTEGRATION_SCHEMAS, RunEventSchema, RunStatusSchema, detectConflicts, expandOccurrences } from "../src/model/index.ts";
import type { IntegrationPath, Run, RunEvent } from "../src/model/index.ts";
import { fixture, FIXTURE_NOW } from "./fixture.ts";
import { handleDav } from "./dav.ts";
import { seedRuns } from "./seed.ts";
import { createLiveHub, type LiveHub } from "./live.ts";

export const FAKE_TOKEN = "test-token";

export interface FakeOptions {
  /** Port; default `BURST_FAKE_PORT` or 0 (a free port). */
  port?: number;
  /** Host; default 127.0.0.1. */
  host?: string;
}

export interface FakeCall {
  path: string;
  body: unknown;
  at: string;
}

interface State {
  runs: Run[];
  seen: Set<string>;
  logs: Map<string, string[]>;
  statusSeq: Map<string, number>;
  now: string;
  calls: FakeCall[];
  /** B08: run id -> fake clock `now` when an event last applied to it (for `GET /api/runs?since=`). */
  updated: Map<string, string>;
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const key = (runId: string, seq: number) => `${runId}#${seq}`;

/** Validates an event against the stored state; returns an error message, or null when it can be applied. */
function eventError(e: RunEvent): string | null {
  if (STATUS_TYPES.has(e.type) && !RunStatusSchema.safeParse(e.payload.status).success) return "payload.status must be a run status";
  return null;
}

function applyEvent(s: State, e: RunEvent): void {
  s.seen.add(key(e.runId, e.seq));
  if (e.type === "log" && typeof e.payload.line === "string") {
    const l = s.logs.get(e.runId) ?? [];
    l.push(e.payload.line);
    s.logs.set(e.runId, l);
  }
  if (STATUS_TYPES.has(e.type)) {
    const st = RunStatusSchema.safeParse(e.payload.status);
    if (!st.success) return;
    const last = s.statusSeq.get(e.runId) ?? -1;
    const r = s.runs.find((x) => x.id === e.runId);
    if (r && e.seq > last) {
      r.status = st.data;
      s.statusSeq.set(e.runId, e.seq);
      // B11: started/ended also stamp the run's times.
      if (e.type === "started") r.startedAt ??= e.ts;
      if (e.type === "ended") r.endedAt = e.ts;
    }
  }
}

// B11: `started`/`ended` carry `payload.status` like `status` events (Claude Code hook, products/burst/hooks).
const STATUS_TYPES = new Set<RunEvent["type"]>(["status", "started", "ended"]);
// B11 (A): a started/ended event for an unknown runId creates a manual Claude Code run (the hook's session id).
const HOOK_AGENT = "claude-pc-1";
const HOOK_DEVICE = "pc-1";
function runFromHookEvent(e: RunEvent): Run | undefined {
  if (e.type !== "started" && e.type !== "ended") return undefined;
  const agent = fixture.agents.find((a) => a.id === HOOK_AGENT && a.kind === "claude-code");
  if (!agent) return undefined;
  return {
    id: e.runId,
    agentId: agent.id,
    deviceId: agent.defaultDeviceId ?? HOOK_DEVICE,
    status: e.type === "started" ? "running" : "succeeded",
    trigger: "manual",
    startedAt: e.ts,
    logRef: `logs/${e.runId}.log`,
    outputs: [],
    sessionRef: e.runId,
    scope: "shared",
  };
}

function freshState(): State {
  const s: State = { runs: clone(fixture.runs), seen: new Set(), logs: new Map(), statusSeq: new Map(), now: FIXTURE_NOW, calls: [], updated: new Map() };
  // Fixture events are already reflected in the runs; replay them only for the ledger, logs and status order.
  for (const e of fixture.runEvents) {
    s.seen.add(key(e.runId, e.seq));
    if (e.type === "log" && typeof e.payload.line === "string") s.logs.set(e.runId, [...(s.logs.get(e.runId) ?? []), e.payload.line]);
    if (STATUS_TYPES.has(e.type)) s.statusSeq.set(e.runId, Math.max(e.seq, s.statusSeq.get(e.runId) ?? -1));
  }
  return s;
}

const startOf = (r: Run) => Date.parse(r.startedAt ?? r.plannedStart ?? "");

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

/** Request body cap (review r1): larger bodies get 413. */
export const MAX_BODY_BYTES = 1024 * 1024;

class HttpError extends Error {
  // Plain field, not a parameter property: Node's type stripping rejects parameter properties.
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    req.on("data", (c: Buffer) => {
      if (done) return;
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        done = true;
        req.pause();
        reject(new HttpError(413, "body too large"));
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!done) resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", reject);
  });
}

function decodeId(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, "malformed id");
  }
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  if (!text) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

async function handle(s: State, req: IncomingMessage, res: ServerResponse, live: LiveHub): Promise<void> {
  const u = new URL(req.url ?? "/", "http://fake.local");
  const path = u.pathname.replace(/\/+$/, "") || "/";
  const q = u.searchParams;
  const method = req.method ?? "GET";
  // CORS for the Vite dev server and the Electron page, on /api only: /__test/* gets no allow-origin,
  // so a web page in the user's browser cannot reset or drive the local fake (review r1).
  if (!path.startsWith("/__test")) {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "authorization, content-type, depth");
    res.setHeader("access-control-allow-methods", "GET, POST, REPORT, OPTIONS"); // REPORT, depth: B10 CalDAV
    // B08 part 2: the fake clock at answer time, so the app can start the live channel with `since` = its load time.
    res.setHeader("access-control-expose-headers", "x-netting-now");
    res.setHeader("x-netting-now", s.now);
  }
  if (method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  // Test controls (no token).
  if (path === "/__test/reset" && method === "POST") {
    Object.assign(s, freshState());
    live.reset();
    return send(res, 200, { ok: true });
  }
  if (path === "/__test/clock") {
    if (method === "GET") return send(res, 200, { now: s.now });
    if (method === "POST") {
      const b = parseJson(await readBody(req));
      const now = b.ok ? (b.value as { now?: unknown }).now : undefined;
      if (typeof now !== "string" || Number.isNaN(Date.parse(now))) return send(res, 400, { error: "now must be a date" });
      s.now = new Date(now).toISOString();
      return send(res, 200, { now: s.now });
    }
  }
  if (path === "/__test/drop-live" && method === "POST") {
    live.drop();
    return send(res, 200, { ok: true });
  }
  if (path === "/__test/seed-runs" && method === "POST") {
    // B12 (A11): synthetic runs for the perf check; removed by /__test/reset.
    const b = parseJson(await readBody(req));
    const next = s.runs.filter((r) => r.id.startsWith("seed-")).length + 1;
    const seeded = seedRuns(b.ok ? b.value : undefined, next);
    if (!seeded.ok) return send(res, 400, { error: seeded.error });
    s.runs.push(...seeded.runs);
    return send(res, 200, { seeded: seeded.runs.length });
  }
  if (path === "/__test/calls" && method === "GET") return send(res, 200, s.calls.map(({ path: p, body }) => ({ path: p, body })));

  if (handleDav(req, res, path, FAKE_TOKEN)) return; // B10: read-only CalDAV fixture
  if (!path.startsWith("/api/") && path !== "/api") return send(res, 404, { error: "not found" });
  if (req.headers.authorization !== `Bearer ${FAKE_TOKEN}`) return send(res, 401, { error: "unauthorized" });

  if (method === "GET") {
    if (path === "/api/devices") return send(res, 200, fixture.devices);
    if (path === "/api/agents") return send(res, 200, fixture.agents);
    if (path === "/api/schedules") return send(res, 200, fixture.schedules);
    if (path === "/api/occurrences") {
      // Same code as the app (B03): planned occurrences of the fixture schedules in [from, to).
      const from = q.get("from");
      const to = q.get("to");
      if (!from || !to || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) return send(res, 400, { error: "from and to must be dates" });
      const agent = q.get("agent");
      const device = q.get("device");
      const occ = expandOccurrences(fixture.schedules, { from, to }).filter(
        (o) => (!agent || o.agentId === agent) && (!device || o.deviceId === device),
      );
      return send(res, 200, occ);
    }
    if (path === "/api/conflicts") {
      // Same code as the app (B09): the rules engine over all runs (current state), then the
      // conflicts whose window overlaps [from, to) (a zero-length window counts when inside it).
      const from = q.get("from") ? Date.parse(q.get("from")!) : -Infinity;
      const to = q.get("to") ? Date.parse(q.get("to")!) : Infinity;
      if (Number.isNaN(from) || Number.isNaN(to)) return send(res, 400, { error: "from/to must be dates" });
      const { devices, agents, schedules, events } = fixture;
      const all = detectConflicts(s.runs, { devices, agents, schedules, personalEvents: events, now: s.now });
      return send(res, 200, all.filter((c) => {
        const ws = Date.parse(c.window.start), we = Date.parse(c.window.end);
        return ws < to && (we > from || (ws === we && ws >= from));
      }));
    }
    if (path === "/api/runs") {
      const from = q.get("from") ? Date.parse(q.get("from")!) : -Infinity;
      const to = q.get("to") ? Date.parse(q.get("to")!) : Infinity;
      if (Number.isNaN(from) || Number.isNaN(to)) return send(res, 400, { error: "from/to must be dates" });
      const since = q.get("since") ? Date.parse(q.get("since")!) : null;
      if (Number.isNaN(since)) return send(res, 400, { error: "since must be a date" });
      const agent = q.get("agent");
      const device = q.get("device");
      const status = q.get("status");
      if (status && !RunStatusSchema.safeParse(status).success) return send(res, 400, { error: "status must be a run status" });
      const hasWindow = q.has("from") || q.has("to");
      const out = s.runs.filter((r) => {
        if (agent && r.agentId !== agent) return false;
        if (device && r.deviceId !== device) return false;
        if (status && r.status !== status) return false;
        if (since !== null && !(Date.parse(s.updated.get(r.id) ?? "") >= since)) return false;
        if (hasWindow) {
          const st = startOf(r);
          if (Number.isNaN(st) || st < from || st >= to) return false;
        }
        return true;
      });
      return send(res, 200, out);
    }
    let m = /^\/api\/schedules\/([^/]+)$/.exec(path);
    if (m) {
      const sch = fixture.schedules.find((x) => x.id === decodeId(m![1]));
      return sch ? send(res, 200, sch) : send(res, 404, { error: "no such schedule" });
    }
    m = /^\/api\/runs\/([^/]+)\/log$/.exec(path);
    if (m) {
      const id = decodeId(m[1]);
      if (!s.runs.some((r) => r.id === id)) return send(res, 404, { error: "no such run" });
      const rawTail = q.get("tail") ?? "200";
      if (!/^[1-9]\d*$/.test(rawTail)) return send(res, 400, { error: "tail must be a positive integer" });
      const tail = Number(rawTail);
      const lines = (s.logs.get(id) ?? []).slice(-tail);
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end(lines.length ? lines.join("\n") + "\n" : "");
      return;
    }
    m = /^\/api\/runs\/([^/]+)$/.exec(path);
    if (m) {
      const r = s.runs.find((x) => x.id === decodeId(m![1]));
      return r ? send(res, 200, r) : send(res, 404, { error: "no such run" });
    }
  }

  if (method === "POST") {
    const b = parseJson(await readBody(req));
    if (!b.ok) return send(res, 400, { error: "invalid JSON" });
    if (path === "/api/run-events") {
      const p = RunEventSchema.safeParse(b.value);
      if (!p.success) return send(res, 400, { error: p.error.message });
      const e = p.data;
      if (!s.runs.some((r) => r.id === e.runId)) {
        const created = runFromHookEvent(e);
        if (!created) return send(res, 404, { error: "no such run" });
        // Never create a run from an invalid event.
        const bad = eventError(e);
        if (bad) return send(res, 400, { error: bad });
        s.runs.push(created);
      }
      if (s.seen.has(key(e.runId, e.seq))) return send(res, 200, { applied: false });
      const err = eventError(e);
      if (err) return send(res, 400, { error: err });
      applyEvent(s, e);
      s.updated.set(e.runId, s.now);
      live.publish({ topic: "runs", run: s.runs.find((r) => r.id === e.runId), at: s.now });
      return send(res, 200, { applied: true });
    }
    // Integration contract calls (ISSUES row 4, Draft): recorded for GET /__test/calls.
    if (Object.prototype.hasOwnProperty.call(INTEGRATION_SCHEMAS, path)) {
      const p = INTEGRATION_SCHEMAS[path as IntegrationPath].safeParse(b.value);
      if (!p.success) return send(res, 400, { error: p.error.message });
      s.calls.push({ path, body: p.data, at: s.now });
      return send(res, 200, { ok: true });
    }
  }

  return send(res, 404, { error: "not found" });
}

export async function startFake(opts: FakeOptions = {}): Promise<{ url: string; close(): Promise<void> }> {
  const s = freshState();
  const live = createLiveHub(() => s.now);
  const envPort = process.env.BURST_FAKE_PORT ? Number(process.env.BURST_FAKE_PORT) : 0;
  const port = opts.port ?? (Number.isFinite(envPort) ? envPort : 0);
  const host = opts.host ?? "127.0.0.1";
  const server = createServer((req, res) => {
    handle(s, req, res, live).catch((err: unknown) => {
      if (err instanceof HttpError && !res.headersSent) {
        if (err.status === 413) res.setHeader("connection", "close");
        send(res, err.status, { error: err.message });
        if (err.status === 413) res.on("finish", () => req.destroy());
        return;
      }
      if (!res.headersSent) send(res, 500, { error: String(err) });
      else res.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });
  server.on("upgrade", (req, socket) => live.upgrade(req, socket, FAKE_TOKEN));
  const addr = server.address() as AddressInfo;
  return {
    url: `http://${host}:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        live.closeAll();
        server.closeAllConnections();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
