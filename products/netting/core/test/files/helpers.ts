// SPDX-License-Identifier: AGPL-3.0-only
// Shared helpers for the NT06 shared-store tests. Synthetic data only. See TEST-CONTRACT.md "NT06".
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../../src/server";
import { fakeHeadscale, fakeClock, type Env, type Core } from "../identity/helpers";

export { addUser, pairDevice, fakeClock } from "../identity/helpers";
export { openStream, drain, sleep } from "../events/helpers";
export type { Env };
export { Item, TrashEntry, Upload, ItemVersion } from "../../../../../packages/netting-api/src/index";

export const DAY = 86_400_000;
export const PART = 5_242_880;
export const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

export interface FakeDisk {
  state: { used: number; total: number; mirror: "ok" | "degraded" };
  status(): Promise<{ used: number; total: number; mirror: "ok" | "degraded" }>;
}
export function fakeDisk(): FakeDisk {
  const d: FakeDisk = { state: { used: 1_000, total: 900_000_000_000, mirror: "ok" }, status: async () => ({ ...d.state }) };
  return d;
}

const cores: Core[] = [];
export async function closeAll() { while (cores.length) await cores.pop()!.close(); }

export interface Res { status: number; body: any; text: string; raw: Buffer; headers: Record<string, any> }
export interface Opts { token?: string | null; headers?: Record<string, string>; json?: unknown; data?: Buffer | string; ip?: string }
export interface FEnv extends Env { url: string; disk: FakeDisk; req(method: string, path: string, o?: Opts): Promise<Res>; }

/** Core with the NT06 options (`defaultQuotaBytes`, `adapters.disk`), a fake clock, listening on port 0. */
export async function startFilesEnv(o: { defaultQuotaBytes?: number; dataDir?: string } = {}): Promise<FEnv> {
  const dataDir = o.dataDir ?? mkdtempSync(join(tmpdir(), "nt06-"));
  const hs = fakeHeadscale(), clock = fakeClock(), disk = fakeDisk();
  const core = createCore({
    dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true,
    adapters: { headscale: hs, disk }, clock, sseHeartbeatMs: 15000,
    ...(o.defaultQuotaBytes !== undefined ? { defaultQuotaBytes: o.defaultQuotaBytes } : {}),
  } as any);
  cores.push(core);
  const { url } = await core.listen();
  const req: FEnv["req"] = async (method, path, x = {}) => {
    const headers: Record<string, string> = { ...(x.headers ?? {}) };
    if (x.token) headers.authorization = `Bearer ${x.token}`;
    let payload: any = undefined;
    if (x.json !== undefined) { payload = x.json; }
    else if (x.data !== undefined) { payload = x.data; headers["content-type"] ??= "application/octet-stream"; }
    const res = await core.app.inject({ method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers, payload, remoteAddress: x.ip ?? "10.0.0.7" });
    let body: any; try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* binary or text */ }
    return { status: res.statusCode, body, text: res.body, raw: res.rawPayload, headers: res.headers };
  };
  const call: Env["call"] = async (m, p, x = {}) => { const r = await req(m, p, { token: x.token, json: x.body, ip: x.ip }); return { status: r.status, body: r.body, text: r.text }; };
  const b = await call("GET", "/__netting/bootstrap");
  return { core, dataDir, hs, clock, adminToken: b.body.token, adminUserId: b.body.userId, call, url, disk, req };
}

/** A paired member with the default scopes of a pc. */
export async function member(env: FEnv, name: string, scopes?: string[]) {
  const { addUser, pairDevice } = await import("../identity/helpers");
  const userId = await addUser(env, name);
  const d = await pairDevice(env, userId, { name: `[pc-${name}]` });
  if (scopes) {
    const r = await env.call("PATCH", `/devices/${d.deviceId}`, { token: env.adminToken, body: { scopes } });
    if (r.status !== 200) throw new Error(`scopes ${r.status} ${r.text}`);
  }
  return { userId, token: d.token, deviceId: d.deviceId };
}

/** POST /files (plain text body) with a fresh Idempotency-Key. */
export async function create(env: FEnv, token: string, path: string, body: string | Buffer = "hello", extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return env.req("POST", "/files", { token, headers: { "idempotency-key": randomUUID(), ...headers }, json: { path, kind: "file", body: typeof body === "string" ? body : body.toString("utf8"), sourceApp: "jolt", ...extra } });
}
export async function createOk(env: FEnv, token: string, path: string, body = "hello") {
  const r = await create(env, token, path, body);
  if (r.status !== 201) throw new Error(`create ${path} -> ${r.status} ${r.text}`);
  return r.body;
}
/** PUT /files/{id} with If-Match = version. */
export const put = (env: FEnv, token: string, id: string, version: number | string | null, data: string, query = "") =>
  env.req("PUT", `/files/${id}${query}`, { token, headers: version === null ? {} : { "if-match": String(version) }, data });
export const readText = async (env: FEnv, token: string, id: string) => (await env.req("GET", `/files/${id}`, { token })).raw.toString("utf8");

/** Every file under <dataDir>/shared/<userId>/ -> relative path. */
export function listShared(dataDir: string, userId: string): string[] {
  const root = join(dataDir, "shared", userId);
  const out: string[] = [];
  const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p) : out.push(p.slice(root.length + 1)); } };
  try { walk(root); } catch { /* none */ }
  return out;
}
export function sharedHas(dataDir: string, userId: string, marker: string): boolean {
  const root = join(dataDir, "shared", userId);
  return listShared(dataDir, userId).some((f) => readFileSync(join(root, f)).includes(marker));
}
