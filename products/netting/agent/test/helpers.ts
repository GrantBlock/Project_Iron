// SPDX-License-Identifier: Apache-2.0
// NT10 fakes. All fixtures are synthetic; fake keys are built at runtime by concatenation so scanners do not flag the source.
import http from "node:http";
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { createAgent, type Agent } from "../src/server";

export const FAKE_AWS = "AKIA" + "FAKEFAKEFAKE0000";
export const FAKE_PEM = "-----BEGIN " + "RSA PRIVATE KEY-----\nMIIFAKEFAKEFAKE\n";
export const FAKE_JWT = ["eyJ" + "hbGciOiJIUzI1NiJ9", "eyJ" + "zdWIiOiJ0ZXN0In0", "c2lnbmF0dXJl" + "ZmFrZQ"].join(".");
export const PAIR_CODE = "[code-123456]";
export const FAKE_CA_PEM = "-----BEGIN " + "CERTIFICATE-----\nFAKEROOT\n-----END CERTIFICATE-----\n";
export const NVIDIA_CSV = "NVIDIA RTX A4000, 37, 2048, 16376\nNVIDIA RTX A4000, 5, 512, 16376\n";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function waitFor<T>(fn: () => T | undefined | false | Promise<T | undefined | false>, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v as T;
    if (Date.now() > end) throw new Error("waitFor timed out");
    await sleep(15);
  }
}

export interface Seen { method: string; url: string; headers: http.IncomingHttpHeaders; body: string }

export interface FakeCore {
  url: string;
  token: string;
  seen: Seen[];
  frames: any[];
  sockets: WebSocket[];
  upgrades: number;
  /** number of successful POST /devices/pair answers; the 2nd and later issue a new token. */
  pairings: number;
  /** "ok" accepts the device token on the link; "revoked" answers 401 on upgrade and on every other call. */
  mode: "ok" | "revoked";
  /** true: POST /devices/pair answers 401 (wrong, used or expired code). */
  rejectPair?: boolean;
  respond?: (req: Seen) => { status: number; body: unknown } | undefined;
  send(obj: unknown): void;
  close(): Promise<void>;
}

export async function startFakeCore(): Promise<FakeCore> {
  const token = "devtok-" + "x".repeat(8) + Math.random().toString(36).slice(2) + "y".repeat(24);
  const core: FakeCore = {
    url: "", token, seen: [], frames: [], sockets: [], upgrades: 0, pairings: 0, mode: "ok",
    send(o) { for (const s of core.sockets) s.send(JSON.stringify(o)); },
    async close() { for (const s of core.sockets) s.terminate(); wss.close(); await new Promise((r) => { server.close(r); server.closeAllConnections(); }); },
  };
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const seen: Seen = { method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks).toString() };
      core.seen.push(seen);
      const out = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
      if (seen.url === "/api/v1/health") return out(200, { ok: true });
      if (seen.url === "/api/v1/ca") { res.writeHead(200, { "content-type": "application/x-pem-file" }); return res.end(FAKE_CA_PEM); }
      if (seen.method === "POST" && seen.url === "/api/v1/devices/pair" && core.rejectPair) return out(401, { code: "unauthorized", message: "bad code" });
      if (seen.method === "POST" && seen.url === "/api/v1/devices/pair") {
        // a second (re-enrol) pairing issues a NEW device token, as the real core does; the old one stops working
        if (++core.pairings > 1) core.token = "devtok-re" + core.pairings + "-" + "n".repeat(24);
        return out(201, { deviceId: "[pc-1]", token: core.token, scopes: ["status", "clips"] });
      }
      if (core.mode === "revoked") return out(401, { code: "unauthorized", message: "revoked" });
      if (seen.headers.authorization !== `Bearer ${core.token}`) return out(401, { code: "unauthorized", message: "bad token" });
      const custom = core.respond?.(seen);
      if (custom) return out(custom.status, custom.body);
      out(200, { echo: true, url: seen.url });
    });
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    core.upgrades++;
    core.seen.push({ method: "UPGRADE", url: req.url!, headers: req.headers, body: "" });
    if (core.mode === "revoked" || req.url !== "/api/v1/agent-link" || req.headers.authorization !== `Bearer ${core.token}`) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      core.sockets.push(ws);
      ws.on("message", (m) => core.frames.push(JSON.parse(m.toString())));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  core.url = `http://127.0.0.1:${(server.address() as any).port}`;
  return core;
}

export function fakeCredentials() {
  const store = new Map<string, string>();
  return {
    store,
    async get(k: string) { return store.get(k); },
    async set(k: string, v: string) { store.set(k, v); },
    async delete(k: string) { store.delete(k); },
  };
}

export function fakeMetrics() {
  const m = {
    nvidia: NVIDIA_CSV as string | null | Error,
    async cpuPct() { return 12.5; },
    async ram() { return { used: 8e9, total: 32e9 }; },
    async disks() { return [{ mount: "C:", used: 1e11, total: 5e11 }]; },
    async nvidiaSmi(): Promise<string> {
      if (m.nvidia === null) throw Object.assign(new Error("ENOENT nvidia-smi"), { code: "ENOENT" });
      if (m.nvidia instanceof Error) throw m.nvidia;
      return m.nvidia;
    },
  };
  return m;
}

export interface ClipEvent {
  type: "text" | "markdown" | "image" | "file" | "snip";
  text?: string; size?: number; sourceApp: string; processName?: string;
  /** Windows clipboard format markers; the agent maps them to osFlags. */
  windowsFormats?: { ExcludeClipboardContentFromMonitorProcessing?: boolean; CanIncludeInClipboardHistory?: 0 | 1 };
  source?: "windows" | "x11" | "wayland";
}
export function fakeClipboard() {
  const subs = new Set<(e: ClipEvent) => void>();
  return {
    onChange(cb: (e: ClipEvent) => void) { subs.add(cb); return () => subs.delete(cb); },
    emit(e: ClipEvent) { for (const s of subs) s(e); },
    get subscribers() { return subs.size; },
  };
}

export function fakeOs() {
  const o = {
    platform: "win32" as "win32" | "linux",
    trusted: [] as string[],
    approvals: [] as string[],
    approve: true,
    async trustCaRoot(pem: string) { o.trusted.push(pem); },
    async approveApp(app: string) { o.approvals.push(app); return o.approve; },
    async tailscalePath(): Promise<"direct" | "relayed" | undefined> { return "direct"; },
  };
  return o;
}

export interface Rig {
  agent: Agent; url: string; core: FakeCore; dataDir: string; logs: string[];
  creds: ReturnType<typeof fakeCredentials>; metrics: ReturnType<typeof fakeMetrics>;
  clipboard: ReturnType<typeof fakeClipboard>; os: ReturnType<typeof fakeOs>;
  stop(): Promise<void>;
}

export async function startRig(opts: Record<string, unknown> = {}): Promise<Rig> {
  const core = await startFakeCore();
  const dataDir = mkdtempSync(join(tmpdir(), "netting-agent-"));
  const creds = fakeCredentials(), metrics = fakeMetrics(), clipboard = fakeClipboard(), os = fakeOs();
  const logs: string[] = [];
  const agent = (createAgent as any)({
    port: 0, coreUrl: core.url, dataDir, log: (l: string) => logs.push(l),
    reconnect: { baseMs: 20, maxMs: 80 },
    adapters: { credentials: creds, metrics, clipboard, os }, ...opts,
  }) as Agent;
  const { url } = await agent.listen();
  return { agent, url, core, dataDir, logs, creds, metrics, clipboard, os, async stop() { await agent.close(); await core.close(); } };
}

export async function enrol(r: Rig, body: Record<string, unknown> = {}) {
  return fetch(r.url + "/api/v1/agent/enrol", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: PAIR_CODE, name: "[pc-1]", ...body }),
  });
}

export async function register(r: Rig, app = "jolt"): Promise<string> {
  const res = await fetch(r.url + "/api/v1/agent/apps/register", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ app, version: "0.1.0" }),
  });
  if (res.status !== 201) throw new Error("register failed " + res.status);
  return (await res.json()).token;
}

export const authed = (token: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...extra });

/** Rig that is enrolled and has one registered app. */
export async function readyRig(opts: Record<string, unknown> = {}) {
  const r = await startRig(opts);
  const e = await enrol(r);
  if (e.status !== 201) throw new Error("enrol failed " + e.status);
  const appToken = await register(r);
  return { r, appToken };
}

/** Every byte under dir, as one string (file names and contents). */
export function dumpDir(dir: string): string {
  let out = "";
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    out += n + "\n" + (statSync(p).isDirectory() ? dumpDir(p) : readFileSync(p, "latin1"));
  }
  return out;
}
