// SPDX-License-Identifier: AGPL-3.0-only
// Shared helpers for the NT08 session-store tests. Synthetic data only. See TEST-CONTRACT.md "NT08".
import { mkdtempSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../../src/server";
import { fakeHeadscale, fakeClock } from "../identity/helpers";
import { fakeDisk, closeAll as closeCores, type FEnv, type Opts } from "../files/helpers";

export { member } from "../files/helpers";
export { openStream, drain, sleep, fakeClock } from "../files/helpers";
export type { FEnv };
export { SessionRecord, Page } from "../../../../../packages/netting-api/src/index";
// (A) The Coder adds these exports to @netting/api (zod): `ShatterSessionBody`, `FragSessionBody`.
export { ShatterSessionBody, FragSessionBody } from "../../../../../packages/netting-api/src/index";

/** Same shape as NT09's FakeAiService/FakeSecrets (copied; swap for the NT09 import once it is merged here). */
export class FakeAi {
  calls: any[] = [];
  chunks = ["alpha ", "beta ", "gamma"];
  usage = { tokensIn: 11, tokensOut: 7 };
  run(req: any) {
    const self = this;
    const it: any = { async *[Symbol.asyncIterator]() {
      self.calls.push(req);
      for (const c of self.chunks) { yield c; await new Promise((r) => setTimeout(r, 5)); }
      it.usage = self.usage;
    } };
    return it;
  }
  async test() { return { ok: true }; }
}
export class FakeSecrets {
  store = new Map<string, string>();
  async get(ref: string) { return this.store.get(ref); }
  async put(ref: string, v: string) { this.store.set(ref, v); }
}
export interface SEnv extends FEnv { ai: FakeAi }

const live: Array<() => Promise<void>> = [];
export async function closeAll() { while (live.length) await live.pop()!(); await closeCores(); }

export async function startSessEnv(): Promise<SEnv> {
  const dataDir = mkdtempSync(join(tmpdir(), "nt08-"));
  const hs = fakeHeadscale(), clock = fakeClock(), disk = fakeDisk(), ai = new FakeAi(), secrets = new FakeSecrets();
  const core = createCore({
    dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true,
    adapters: { headscale: hs, disk, ai, secrets }, clock, sseHeartbeatMs: 15000,
  } as any);
  live.push(() => core.close());
  const { url } = await core.listen();
  const req: FEnv["req"] = async (method, path, x: Opts = {}) => {
    const headers: Record<string, string> = { ...(x.headers ?? {}) };
    if (x.token) headers.authorization = `Bearer ${x.token}`;
    const res = await core.app.inject({ method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers, payload: (x.json ?? x.data) as any, remoteAddress: x.ip ?? "10.0.0.7" });
    let body: any; try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* text */ }
    return { status: res.statusCode, body, text: res.body, raw: res.rawPayload, headers: res.headers };
  };
  const call: FEnv["call"] = async (m, p, x = {}) => { const r = await req(m, p, { token: x.token, json: x.body, ip: x.ip }); return { status: r.status, body: r.body, text: r.text }; };
  const b = await call("GET", "/__netting/bootstrap");
  return { core, dataDir, hs, clock, adminToken: b.body.token, adminUserId: b.body.userId, call, url, disk, req, ai } as SEnv;
}

/** A second paired device for an existing user: used for the "two devices" tests. */
export async function extraDevice(env: SEnv, userId: string, name: string) {
  const { pairDevice } = await import("../identity/helpers");
  const d = await pairDevice(env, userId, { name });
  return { token: d.token as string, deviceId: d.deviceId as string };
}

export const T0 = "2026-01-01T00:00:00.000Z";
export const at = (ms: number) => new Date(Date.parse(T0) + ms).toISOString();

/** Synthetic Shatter session body (Shatter SPEC data model: Session). */
export const shatterBody = () => ({
  name: "[session-1]", state: "wip", pinned: false, lastActivity: T0, tags: ["synthetic"],
  nodes: [{ id: "n1", name: "[pc-1]" }, { id: "n2", name: "[pc-2]" }],
  connections: [{ id: "c1", node: "n2", port: 5900, protocol: "vnc", mode: "view-only" }],
  shortcuts: [{ id: "s1", label: "[shortcut-1]", target: "[netting-host]" }],
  shatterFile: "[session-1].shatter",
});
/** Synthetic Frag Shared-thread body (messages, notes, shots as file names only, summary). */
export const fragBody = () => ({
  title: "[thread-1]", summary: "synthetic summary",
  messages: [
    { id: "m-1", role: "user", text: "synthetic question 1", at: T0 },
    { id: "m-2", role: "assistant", text: "synthetic answer 1", at: at(1000) },
  ],
  notes: [{ id: "note-1", text: "synthetic note 1", at: at(2000) }],
  shots: [{ id: "shot-1", fileName: "a.png", at: at(3000) }],
});

/** POST /sessions with a fresh Idempotency-Key. */
export const createSession = (env: SEnv, token: string, o: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  env.req("POST", "/sessions", { token, headers: { "idempotency-key": randomUUID(), ...headers }, json: { kind: "frag", ownerApp: "frag", scope: "shared", body: fragBody(), ...o } });
export async function createOk(env: SEnv, token: string, o: Record<string, unknown> = {}) {
  const r = await createSession(env, token, o);
  if (r.status !== 201) throw new Error(`create session -> ${r.status} ${r.text}`);
  return r.body;
}
/** PUT /sessions/{id}; `ifMatch` null omits the header. */
export const putSession = (env: SEnv, token: string, id: string, ifMatch: number | null, json: unknown, query = "") =>
  env.req("PUT", `/sessions/${id}${query}`, { token, headers: ifMatch === null ? {} : { "if-match": String(ifMatch) }, json });
export const appendItem = (env: SEnv, token: string, id: string, json: unknown) => env.req("POST", `/sessions/${id}/items`, { token, json });
export const getSession = (env: SEnv, token: string, id: string) => env.req("GET", `/sessions/${id}`, { token });

/** Give the user an AI service (NT09 PUT /ai/config). */
export const configureAi = (env: SEnv, token: string) =>
  env.req("PUT", "/ai/config", { token, json: { kind: "claude", model: "model-x", apiKey: "test-key-not-real-A" } });
