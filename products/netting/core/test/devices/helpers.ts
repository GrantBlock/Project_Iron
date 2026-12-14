// SPDX-License-Identifier: AGPL-3.0-only
// Shared helpers for the NT04 device-registry tests. Synthetic data only. See TEST-CONTRACT.md "NT04".
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import { createCore } from "../../src/server";
import { fakeClock, type Env, type Core, type FakeClock } from "../identity/helpers";
import { openStream, type Stream } from "../events/helpers";

export { addUser, pairDevice } from "../identity/helpers";
export { openStream, sleep, drain, type Stream } from "../events/helpers";

export interface HsNode { id: string; online: boolean; lastSeen: string; tags: string[] }
export interface FakeHeadscale2 {
  expired: string[]; nodes: HsNode[];
  expireNode(id: string): Promise<void>;
  listNodes(): Promise<HsNode[]>;
}
export function fakeHeadscale2(): FakeHeadscale2 {
  const f: FakeHeadscale2 = {
    expired: [], nodes: [],
    async expireNode(id) { f.expired.push(id); },
    async listNodes() { return f.nodes.map((n) => ({ ...n })); },
  };
  return f;
}

const cores: Core[] = [];
const sockets: WebSocket[] = [];
const streams: Stream[] = [];
export async function closeAll() {
  while (streams.length) streams.pop()!.close();
  while (sockets.length) { try { sockets.pop()!.terminate(); } catch { /* */ } }
  while (cores.length) await cores.pop()!.close();
}

export type DevEnv = Env & { url: string; hs: FakeHeadscale2; clock: FakeClock };
export async function startDevEnv(): Promise<DevEnv> {
  const dataDir = mkdtempSync(join(tmpdir(), "nt04-"));
  const hs = fakeHeadscale2();
  const clock = fakeClock();
  const core = createCore({
    dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true,
    adapters: { headscale: hs }, clock,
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
  return { core, dataDir, hs, clock, adminToken: r.body.token, adminUserId: r.body.userId, call, url };
}

export function openFeed(env: DevEnv, token: string, topics: string, watch?: string) {
  return openStream(env.url, token, topics + (watch ? `&watch=${watch}` : "")).then((s) => { streams.push(s); return s; });
}

export interface AgentLink {
  frames: any[];
  send(f: unknown): void;
  /** First not-yet-consumed frame matching pred, or reject on timeout. */
  next(pred: (f: any) => boolean, timeoutMs?: number): Promise<any>;
  /** Resolves with the close code, or null on timeout. */
  closed(timeoutMs?: number): Promise<number | null>;
  close(): void;
}

/** Open the agent link. Resolves with { link } on upgrade or { status } when the server rejects the upgrade. */
export function connectAgent(env: DevEnv, token: string | null): Promise<{ link?: AgentLink; status?: number }> {
  const wsUrl = env.url.replace(/^http/, "ws") + "/api/v1/agent-link";
  const ws = new WebSocket(wsUrl, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  sockets.push(ws);
  const frames: any[] = [];
  let consumed = 0, closeCode: number | null | undefined;
  const waiters: Array<() => void> = [];
  const wake = () => waiters.splice(0).forEach((w) => w());
  const wait = (ms: number) => new Promise<void>((r) => { const t = setTimeout(r, ms); waiters.push(() => { clearTimeout(t); r(); }); });
  ws.on("message", (d) => { try { frames.push(JSON.parse(d.toString())); } catch { frames.push({ raw: d.toString() }); } wake(); });
  ws.on("close", (code) => { closeCode = code; wake(); });
  const link: AgentLink = {
    frames,
    send: (f) => ws.send(JSON.stringify(f)),
    next: async (pred, timeoutMs = 2000) => {
      const end = Date.now() + timeoutMs;
      for (;;) {
        while (consumed < frames.length) { const f = frames[consumed++]; if (pred(f)) return f; }
        if (Date.now() >= end) throw new Error(`no matching frame in ${timeoutMs} ms (got ${JSON.stringify(frames)})`);
        await wait(end - Date.now());
      }
    },
    closed: async (timeoutMs = 5000) => {
      const end = Date.now() + timeoutMs;
      while (closeCode === undefined && Date.now() < end) await wait(end - Date.now());
      return closeCode ?? null;
    },
    close: () => ws.close(),
  };
  return new Promise((resolve) => {
    ws.on("open", () => resolve({ link }));
    ws.on("unexpected-response", (_req, res) => { res.resume(); resolve({ status: res.statusCode }); });
    ws.on("error", () => { /* surfaced via unexpected-response or close */ });
  });
}

export const report = (over: Record<string, unknown> = {}) => ({
  cpuPct: 12.5, ram: { used: 8_000_000_000, total: 32_000_000_000 },
  gpus: [{ name: "[gpu-1]", utilPct: 40, vramUsed: 2_000_000_000, vramTotal: 12_000_000_000 }],
  disks: [{ mount: "/", used: 100_000_000_000, total: 500_000_000_000 }],
  appsRunning: [{ app: "[app-1]", version: "1.0.0", running: true }],
  ...over,
});

/** Member user with a pc (agent) and a browser (client) device; the pc is linked to Headscale node-42. */
export async function setupMember(env: DevEnv, name = "[member-1]") {
  const { addUser, pairDevice } = await import("../identity/helpers");
  const userId = await addUser(env, name, "member");
  env.hs.nodes.push({ id: "node-42", online: false, lastSeen: "2025-12-31T23:00:00.000Z", tags: ["tag:pc"] });
  const pc = await pairDevice(env, userId, { kind: "pc", name: "[pc-1]", os: "linux", headscaleNodeId: "node-42" });
  const browser = await pairDevice(env, userId, { kind: "browser", name: "[browser-1]", os: "linux" });
  return { userId, pc, browser };
}
