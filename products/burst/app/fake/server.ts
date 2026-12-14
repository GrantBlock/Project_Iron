// SPDX-License-Identifier: AGPL-3.0-only
// Fake Netting core server (B02): plain node:http, serves the fixture under /api (SPEC "Netting core APIs", ISSUES row 3).
// Test controls under /__test (no token). See CONTRACT-B02.md.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { RunEventSchema } from "../src/model/index.ts";
import type { Run, RunEvent } from "../src/model/index.ts";
import { fixture, FIXTURE_NOW } from "./fixture.ts";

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
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const key = (runId: string, seq: number) => `${runId}#${seq}`;

function applyEvent(s: State, e: RunEvent): void {
  s.seen.add(key(e.runId, e.seq));
  if (e.type === "log" && typeof e.payload.line === "string") {
    const l = s.logs.get(e.runId) ?? [];
    l.push(e.payload.line);
    s.logs.set(e.runId, l);
  }
  if (STATUS_TYPES.has(e.type) && typeof e.payload.status === "string") {
    const last = s.statusSeq.get(e.runId) ?? -1;
    const r = s.runs.find((x) => x.id === e.runId);
    if (r && e.seq > last) {
      r.status = e.payload.status as Run["status"];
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
  const s: State = { runs: clone(fixture.runs), seen: new Set(), logs: new Map(), statusSeq: new Map(), now: FIXTURE_NOW, calls: [] };
  // Fixture events are already reflected in the runs; replay them only for the ledger, logs and status order.
  for (const e of fixture.runEvents) {
    s.seen.add(key(e.runId, e.seq));
    if (e.type === "log" && typeof e.payload.line === "string") s.logs.set(e.runId, [...(s.logs.get(e.runId) ?? []), e.payload.line]);
    if (e.type === "status") s.statusSeq.set(e.runId, Math.max(e.seq, s.statusSeq.get(e.runId) ?? -1));
  }
  return s;
}

const startOf = (r: Run) => Date.parse(r.startedAt ?? r.plannedStart ?? "");

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.setEncoding("utf8");
    req.on("data", (c: string) => (data += c));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  if (!text) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

async function handle(s: State, req: IncomingMessage, res: ServerResponse): Promise<void> {
  // CORS for the Vite dev server and the Electron page (localhost only).
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "authorization, content-type");
  res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  const u = new URL(req.url ?? "/", "http://fake.local");
  const path = u.pathname.replace(/\/+$/, "") || "/";
  const q = u.searchParams;
  const method = req.method ?? "GET";

  // Test controls (no token).
  if (path === "/__test/reset" && method === "POST") {
    Object.assign(s, freshState());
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
  if (path === "/__test/calls" && method === "GET") return send(res, 200, s.calls.map(({ path: p, body }) => ({ path: p, body })));

  if (!path.startsWith("/api/") && path !== "/api") return send(res, 404, { error: "not found" });
  if (req.headers.authorization !== `Bearer ${FAKE_TOKEN}`) return send(res, 401, { error: "unauthorized" });

  if (method === "GET") {
    if (path === "/api/devices") return send(res, 200, fixture.devices);
    if (path === "/api/agents") return send(res, 200, fixture.agents);
    if (path === "/api/schedules") return send(res, 200, fixture.schedules);
    if (path === "/api/occurrences") return send(res, 200, []); // B03 fills it
    if (path === "/api/conflicts") return send(res, 200, []); // B09 fills it
    if (path === "/api/runs") {
      const from = q.get("from") ? Date.parse(q.get("from")!) : -Infinity;
      const to = q.get("to") ? Date.parse(q.get("to")!) : Infinity;
      if (Number.isNaN(from) || Number.isNaN(to)) return send(res, 400, { error: "from/to must be dates" });
      const agent = q.get("agent");
      const device = q.get("device");
      const status = q.get("status");
      const hasWindow = q.has("from") || q.has("to");
      const out = s.runs.filter((r) => {
        if (agent && r.agentId !== agent) return false;
        if (device && r.deviceId !== device) return false;
        if (status && r.status !== status) return false;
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
      const sch = fixture.schedules.find((x) => x.id === decodeURIComponent(m![1]));
      return sch ? send(res, 200, sch) : send(res, 404, { error: "no such schedule" });
    }
    m = /^\/api\/runs\/([^/]+)\/log$/.exec(path);
    if (m) {
      const id = decodeURIComponent(m[1]);
      if (!s.runs.some((r) => r.id === id)) return send(res, 404, { error: "no such run" });
      const tail = Math.max(0, Number.parseInt(q.get("tail") ?? "200", 10) || 200);
      const lines = (s.logs.get(id) ?? []).slice(-tail);
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end(lines.length ? lines.join("\n") + "\n" : "");
      return;
    }
    m = /^\/api\/runs\/([^/]+)$/.exec(path);
    if (m) {
      const r = s.runs.find((x) => x.id === decodeURIComponent(m![1]));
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
        s.runs.push(created);
      }
      if (s.seen.has(key(e.runId, e.seq))) return send(res, 200, { applied: false });
      applyEvent(s, e);
      return send(res, 200, { applied: true });
    }
    // Integration contract calls (ISSUES row 4, Draft): recorded for GET /__test/calls.
    if (/^\/api\/integrations\/(jolt\/open|shatter\/open|distill\/append)$/.test(path)) {
      s.calls.push({ path, body: b.value, at: s.now });
      return send(res, 200, { ok: true });
    }
  }

  return send(res, 404, { error: "not found" });
}

export async function startFake(opts: FakeOptions = {}): Promise<{ url: string; close(): Promise<void> }> {
  const s = freshState();
  const envPort = process.env.BURST_FAKE_PORT ? Number(process.env.BURST_FAKE_PORT) : 0;
  const port = opts.port ?? (Number.isFinite(envPort) ? envPort : 0);
  const host = opts.host ?? "127.0.0.1";
  const server = createServer((req, res) => {
    handle(s, req, res).catch((err: unknown) => {
      if (!res.headersSent) send(res, 500, { error: String(err) });
      else res.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });
  const addr = server.address() as AddressInfo;
  return {
    url: `http://${host}:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
