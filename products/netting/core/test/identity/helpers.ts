// SPDX-License-Identifier: AGPL-3.0-only
// Shared helpers for the NT03 identity tests. Synthetic data only. See TEST-CONTRACT.md "NT03".
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../../src/server";

export type Core = ReturnType<typeof createCore>;

export interface FakeHeadscale {
  expired: string[];
  failWith?: Error;
  expireNode(nodeId: string): Promise<void>;
}
export function fakeHeadscale(): FakeHeadscale {
  const f: FakeHeadscale = {
    expired: [],
    async expireNode(nodeId: string) {
      f.expired.push(nodeId);
      if (f.failWith) throw f.failWith;
    },
  };
  return f;
}

export interface FakeClock { t: number; now(): number; advance(ms: number): void }
export function fakeClock(startIso = "2026-01-01T00:00:00.000Z"): FakeClock {
  const c: FakeClock = { t: Date.parse(startIso), now: () => c.t, advance: (ms) => { c.t += ms; } };
  return c;
}

export const MIN = 60_000;
const cores: Core[] = [];
export async function closeAll() { while (cores.length) await cores.pop()!.close(); }

export interface Env {
  core: Core;
  dataDir: string;
  hs: FakeHeadscale;
  clock: FakeClock;
  adminToken: string;
  adminUserId: string;
  call: (method: string, path: string, opts?: { token?: string | null; body?: unknown; ip?: string }) => Promise<{ status: number; body: any; text: string }>;
}

export async function startEnv(o: { dataDir?: string; hs?: FakeHeadscale; clock?: FakeClock; bootstrapAdmin?: boolean; testHook?: boolean } = {}): Promise<Env> {
  const dataDir = o.dataDir ?? mkdtempSync(join(tmpdir(), "nt03-"));
  const hs = o.hs ?? fakeHeadscale();
  const clock = o.clock ?? fakeClock();
  const core = createCore({
    dataDir, host: "127.0.0.1", port: 0,
    testHook: o.testHook ?? true,
    bootstrapAdmin: o.bootstrapAdmin ?? true,
    adapters: { headscale: hs },
    clock,
  } as any);
  cores.push(core);
  await core.listen();
  const call: Env["call"] = async (method, path, opts = {}) => {
    const headers: Record<string, string> = {};
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    const res = await core.app.inject({
      method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers,
      payload: opts.body === undefined ? undefined : (opts.body as any),
      remoteAddress: opts.ip ?? "10.0.0.7",
    });
    let body: any = undefined;
    try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* not JSON */ }
    return { status: res.statusCode, body, text: res.body };
  };
  let adminToken = "", adminUserId = "";
  if ((o.bootstrapAdmin ?? true) && (o.testHook ?? true)) {
    const r = await call("GET", "/__netting/bootstrap");
    adminToken = r.body?.token; adminUserId = r.body?.userId;
  }
  return { core, dataDir, hs, clock, adminToken, adminUserId, call };
}

/** Admin creates a user; returns the user id. */
export async function addUser(env: Env, name: string, role: "admin" | "member" = "member"): Promise<string> {
  const r = await env.call("POST", "/users", { token: env.adminToken, body: { name, role } });
  if (r.status !== 201 && r.status !== 200) throw new Error(`addUser ${r.status} ${r.text}`);
  return r.body.id;
}

export async function newCode(env: Env, userId: string, kind: "pc" | "phone" | "browser" = "pc"): Promise<string> {
  const r = await env.call("POST", "/pairing-codes", { token: env.adminToken, body: { kind, userId } });
  if (r.status !== 201 && r.status !== 200) throw new Error(`newCode ${r.status} ${r.text}`);
  return r.body.code;
}

/** Full pairing for a user; returns { deviceId, token, scopes }. */
export async function pairDevice(env: Env, userId: string, o: { kind?: "pc" | "phone" | "browser"; name?: string; os?: string; headscaleNodeId?: string } = {}) {
  const kind = o.kind ?? "pc";
  const code = await newCode(env, userId, kind);
  const r = await env.call("POST", "/devices/pair", {
    body: { code, name: o.name ?? "[pc-1]", kind, os: o.os ?? "linux", ...(o.headscaleNodeId ? { headscaleNodeId: o.headscaleNodeId } : {}) },
  });
  if (r.status !== 200 && r.status !== 201) throw new Error(`pair ${r.status} ${r.text}`);
  return r.body as { deviceId: string; token: string; scopes: string[] };
}

/** Every file in the data dir (netting.db, -wal, -shm, ...) as one Buffer-latin1 string. */
export function dataDirBytes(dir: string): string {
  return readdirSync(dir).map((f) => readFileSync(join(dir, f)).toString("latin1")).join("\n");
}
