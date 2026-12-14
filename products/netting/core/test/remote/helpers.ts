// SPDX-License-Identifier: AGPL-3.0-only
// Shared helpers for the NT11 remote and ports tests. Synthetic data only. See TEST-CONTRACT.md "NT11".
import http from "node:http";
import net from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket, { WebSocketServer } from "ws";
import { createCore } from "../../src/server";
import { fakeClock, addUser, pairDevice, type Env, type Core, type FakeClock } from "../identity/helpers";
import { openStream, type Stream } from "../events/helpers";
import { fakeHeadscale2, connectAgent, setupMember, report, closeAll as closeDevices, type AgentLink, type DevEnv, type FakeHeadscale2 } from "../devices/helpers";
// The real websockify module (Coder: core/src/remote/websockify.ts, exports createWebsockify()).
import { createWebsockify } from "../../src/remote/websockify";

export { addUser, pairDevice, setupMember, report, connectAgent, type AgentLink };
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function waitFor<T>(fn: () => T | undefined | false | Promise<T | undefined | false>, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v as T; if (Date.now() > end) throw new Error("waitFor timed out"); await sleep(15); }
}
export const MIN = 60_000;
export const PUBLIC_HOST = "netting.invalid"; // stands for [netting-host]

/** Spy around the real websockify: records start/stop and keeps the bridge behaviour. */
export interface Websockify { starts: Array<{ sessionId: string; target: { host: string; port: number } }>; stops: string[]; active: Set<string> }
export function spyWebsockify(): Websockify & { start(sessionId: string, target: { host: string; port: number }): Promise<any> } {
  const real = createWebsockify();
  const s: any = { starts: [], stops: [], active: new Set<string>() };
  s.start = async (sessionId: string, target: { host: string; port: number }) => {
    s.starts.push({ sessionId, target }); s.active.add(sessionId);
    const bridge = await real.start(sessionId, target);
    return { ...bridge, async stop() { s.stops.push(sessionId); s.active.delete(sessionId); return bridge.stop(); } };
  };
  return s;
}

export interface ProbeCall { deviceId: string; host: string; port: number; scheme: string; path: string }
export function fakePorts() {
  const p = {
    calls: [] as ProbeCall[], up: true as boolean, host: "127.0.0.1", hostOverrides: {} as Record<string, string>,
    async probe(t: ProbeCall) { p.calls.push(t); return p.up; },
    async resolveHost(deviceId: string) { return p.hostOverrides[deviceId] ?? p.host; },
  };
  return p;
}

const cores: Core[] = [];
const closers: Array<() => Promise<void> | void> = [];
export async function closeAll() {
  while (closers.length) { try { await closers.pop()!(); } catch { /* */ } }
  await closeDevices();
  while (cores.length) await cores.pop()!.close();
}

export interface RemEnv extends Env { url: string; hs: FakeHeadscale2; clock: FakeClock; ws: ReturnType<typeof spyWebsockify>; ports: ReturnType<typeof fakePorts> }
/** `strict: true` runs core with no test allow-list (NT11 r2, B1): only 100.64.0.0/10 targets pass. Default allows 127.0.0.1 for the echo/upstream fixtures. */
export async function startRemEnv(o: { strict?: boolean } = {}): Promise<RemEnv> {
  const dataDir = mkdtempSync(join(tmpdir(), "nt11-"));
  const hs = fakeHeadscale2(), clock = fakeClock(), ws = spyWebsockify(), ports = fakePorts();
  const core = createCore({
    dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true, tickMs: 20, publicHost: PUBLIC_HOST,
    adapters: { headscale: hs, websockify: ws, ports }, clock,
    ...(o.strict ? {} : { testAllowTargets: ["127.0.0.1"] }), // (A) test-only hook (NT11 r2 B1): extra exact hosts the target check accepts
  } as any);
  cores.push(core);
  const { url } = await core.listen();
  const call: Env["call"] = async (method, path, opts = {}) => {
    const headers: Record<string, string> = {};
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    const res = await core.app.inject({
      method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers,
      payload: opts.body === undefined ? undefined : (opts.body as any), remoteAddress: opts.ip ?? "10.0.0.7",
    });
    let body: any; try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* */ }
    return { status: res.statusCode, body, text: res.body };
  };
  const r = await call("GET", "/__netting/bootstrap");
  return { core, dataDir, hs, clock, ws, ports, adminToken: r.body.token, adminUserId: r.body.userId, call, url };
}

/** Echo server standing in for a PC's VNC server (A). */
export async function startEcho(): Promise<{ port: number; connections: number; received: Buffer[]; close(): Promise<void> }> {
  const e = { port: 0, connections: 0, received: [] as Buffer[], close: async () => {} };
  const sockets = new Set<net.Socket>();
  const srv = net.createServer((s) => { e.connections++; sockets.add(s); s.on("close", () => sockets.delete(s)); s.on("data", (d) => { e.received.push(d); s.write(d); }); s.on("error", () => {}); });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  e.port = (srv.address() as any).port;
  e.close = async () => { for (const s of sockets) s.destroy(); await new Promise((r) => srv.close(r)); };
  closers.push(e.close);
  return e;
}

export interface FakeAgent { link: AgentLink; started: any[]; stopped: any[]; modes: any[]; failStart?: boolean; host: string; port: number }
/** Answers vnc.start / vnc.stop / vnc.mode like the Agent would; `port` is the echo server. */
export async function fakeAgent(env: RemEnv, pcToken: string, target: { host?: string; port: number }): Promise<FakeAgent> {
  const c = await connectAgent(env as unknown as DevEnv, pcToken);
  if (!c.link) throw new Error("agent link rejected " + c.status);
  const link = c.link;
  const a: FakeAgent = { link, started: [], stopped: [], modes: [], host: target.host ?? "127.0.0.1", port: target.port };
  link.send({ type: "heartbeat", report: report(), path: "direct", agentVersion: "0.1.0", capabilities: ["vnc"] });
  (async () => {
    // Own cursor over link.frames: link.next() shares one cursor with the tests, so using it here would consume the frames they assert on.
    let seen = 0; const end = Date.now() + 600_000;
    for (;;) {
      let f: any;
      for (;;) {
        while (seen < link.frames.length) { const x = link.frames[seen++]; if (x.type === "command" && /^vnc\./.test(x.name)) { f = x; break; } }
        if (f) break;
        if (Date.now() > end) return;
        await sleep(10);
      }
      const ok = (data: unknown = {}) => link.send({ type: "result", id: f.id, ok: true, data });
      if (f.name === "vnc.start") {
        a.started.push(f.args);
        if (a.failStart) link.send({ type: "result", id: f.id, ok: false, error: { code: "vnc-failed", message: "no" } });
        else ok({ host: a.host, port: a.port });
      } else if (f.name === "vnc.stop") { a.stopped.push(f.args); ok(); }
      else if (f.name === "vnc.mode") { a.modes.push(f.args); ok(); }
    }
  })();
  return a;
}

/** Owner member with the PC (linked, agent connected) and a second PC used as the requesting client (pcs carry `remote` and `ports`). */
export async function setupRemote(env: RemEnv, echoPort: number) {
  const m = await setupMember(env);
  const client = await pairDevice(env, m.userId, { kind: "pc", name: "[pc-2]", os: "linux" });
  const agent = await fakeAgent(env, m.pc.token, { port: echoPort });
  return { ...m, client, agent };
}
/** A second member with a pc token (scopes remote, ports) who does not own `[pc-1]`. */
export async function otherMember(env: RemEnv) {
  const userId = await addUser(env, "[member-2]", "member");
  const pc = await pairDevice(env, userId, { kind: "pc", name: "[pc-3]", os: "linux" });
  return { userId, pc };
}

export function openFeed(env: RemEnv, token: string, topics: string): Promise<Stream> {
  return openStream(env.url, token, topics).then((s) => { closers.push(() => s.close()); return s; });
}

export interface WsConn { status?: number; ws?: WebSocket; messages: Buffer[]; closeCode(ms?: number): Promise<number | null>; next(ms?: number): Promise<Buffer> }
/** Open a WebSocket on core; resolves with `status` when the upgrade is refused. */
export function wsOpen(url: string, path: string, headers: Record<string, string> = {}, protocols?: string[]): Promise<WsConn> {
  const ws = new WebSocket(url.replace(/^http/, "ws") + path, protocols, { headers });
  closers.push(() => { try { ws.terminate(); } catch { /* */ } });
  const messages: Buffer[] = []; let consumed = 0, code: number | null | undefined;
  const waiters: Array<() => void> = []; const wake = () => waiters.splice(0).forEach((w) => w());
  const wait = (ms: number) => new Promise<void>((r) => { const t = setTimeout(r, ms); waiters.push(() => { clearTimeout(t); r(); }); });
  ws.on("message", (d) => { messages.push(Buffer.from(d as Buffer)); wake(); });
  ws.on("close", (c) => { code = c; wake(); });
  const conn: WsConn = {
    ws, messages,
    next: async (ms = 2000) => { const end = Date.now() + ms; while (consumed >= messages.length) { if (Date.now() >= end) throw new Error("no message"); await wait(end - Date.now()); } return messages[consumed++]; },
    closeCode: async (ms = 3000) => { const end = Date.now() + ms; while (code === undefined && Date.now() < end) await wait(end - Date.now()); return code ?? null; },
  };
  return new Promise((resolve) => {
    ws.on("open", () => resolve(conn));
    ws.on("unexpected-response", (_q, res) => { res.resume(); resolve({ ...conn, ws: undefined, status: res.statusCode }); });
    ws.on("error", () => {});
  });
}

/** Plain HTTP request to core with an arbitrary Host header. */
export function httpReq(url: string, o: { method?: string; path: string; host?: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }> {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, method: o.method ?? "GET", path: o.path, headers: { ...(o.host ? { host: o.host } : {}), ...o.headers } }, (res) => {
      const ch: Buffer[] = []; res.on("data", (c) => ch.push(c)); res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, text: Buffer.concat(ch).toString() }));
    });
    req.on("error", reject); if (o.body) req.write(o.body); req.end();
  });
}

/** Fake upstream web app on a PC: HTTP (records requests) plus a WebSocket echo at any path. */
export async function startUpstream(o: { setCookie?: string[] } = {}) {
  const u = { port: 0, seen: [] as Array<{ method: string; url: string; host?: string; cookie?: string; auth?: string; body: string }>, close: async () => {} };
  const srv = http.createServer((req, res) => {
    const ch: Buffer[] = []; req.on("data", (c) => ch.push(c));
    req.on("end", () => {
      u.seen.push({ method: req.method!, url: req.url!, host: req.headers.host, cookie: req.headers.cookie, auth: req.headers.authorization, body: Buffer.concat(ch).toString() });
      res.writeHead(200, { "content-type": "text/plain", "x-upstream": "yes", ...(o.setCookie ? { "set-cookie": o.setCookie } : {}) }); res.end("hello from [app-1] " + req.url);
    });
  });
  const wss = new WebSocketServer({ server: srv });
  wss.on("connection", (s) => s.on("message", (d, bin) => s.send(d, { binary: bin })));
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  u.port = (srv.address() as any).port;
  u.close = async () => { for (const c of wss.clients) c.terminate(); wss.close(); await new Promise((r) => { srv.close(r); srv.closeAllConnections(); }); };
  closers.push(u.close);
  return u;
}
