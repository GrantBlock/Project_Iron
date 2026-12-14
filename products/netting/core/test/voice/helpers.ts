// SPDX-License-Identifier: AGPL-3.0-only
// Shared helpers for the V2 transcription tests. Synthetic data only; no real speech service. See TEST-CONTRACT.md "V2".
import { startFilesEnv, member, create, type FEnv } from "../files/helpers";
import { createCore } from "../../src/server";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeHeadscale, fakeClock } from "../identity/helpers";

export { member, create, closeAll, sha } from "../files/helpers";
export { openStream, drain, sleep } from "../events/helpers";
export type { FEnv };
export const sleepMs = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const SEGMENTS = [
  { startMs: 0, endMs: 1250, text: "Hello from the invented fixture." },
  { startMs: 1250, endMs: 3600, text: "Second invented sentence." },
];
export const TRANSCRIPT_MD = "# Transcript\n\n[00:00:00.000] Hello from the invented fixture.\n[00:00:01.250] Second invented sentence.\n";

export type SpeechJob = { state: "queued" | "running" | "done" | "failed"; transcript?: string; error?: string };

/** SpeechAdapter fake: submit({name, bytes, language?}) -> {id}; job(id) -> SpeechJob. Tests move jobs through states by hand. */
export class FakeSpeech {
  submits: Array<{ name: string; bytes: Buffer; language?: string }> = [];
  jobs = new Map<string, SpeechJob>();
  jobCalls = 0;
  submitError: Error | null = null;
  auto: SpeechJob | null = { state: "done", transcript: TRANSCRIPT_MD };  // state every new job starts in; null = "queued"
  async status() { return { stt: "parakeet-tdt-0.6b-v3", tts: null, vad: null, agent: false, gpu: null }; }
  async submit(a: { name: string; bytes: Buffer; language?: string }) {
    if (this.submitError) throw this.submitError;
    this.submits.push({ name: a.name, bytes: Buffer.from(a.bytes), language: a.language });
    const id = `sp-${this.submits.length}`;
    this.jobs.set(id, { ...(this.auto ?? { state: "queued" }) });
    return { id };
  }
  async job(id: string): Promise<SpeechJob> {
    this.jobCalls++;
    const j = this.jobs.get(id); if (!j) throw new Error("unknown job");
    return { ...j };
  }
  set(id: string, j: SpeechJob) { this.jobs.set(id, j); }
}

export interface VEnv extends FEnv { speech: FakeSpeech }
/** Core listening on port 0 with adapters.speech = FakeSpeech and a short poll interval (`speechPollMs`, A: option added by V2). */
export async function startVoiceEnv(o: { speech?: FakeSpeech; speechPollMs?: number; dataDir?: string; [k: string]: any } = {}): Promise<VEnv> {
  const { speech: _s, speechPollMs, dataDir: _d, ...extra } = o;
  const speech = o.speech ?? new FakeSpeech();
  const base = await startFilesEnv({ dataDir: o.dataDir });
  await base.core.close();
  const dataDir = o.dataDir ?? mkdtempSync(join(tmpdir(), "v2-"));
  const hs = fakeHeadscale(), clock = fakeClock();
  const core = createCore({
    dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true,
    adapters: { headscale: hs, disk: base.disk, speech }, clock, sseHeartbeatMs: 15000, speechPollMs: speechPollMs ?? 10, ...extra,
  } as any);
  (globalThis as any).__v2cores ??= []; (globalThis as any).__v2cores.push(core);
  const { url } = await core.listen();
  const req: FEnv["req"] = async (method, path, x = {}) => {
    const headers: Record<string, string> = { ...(x.headers ?? {}) };
    if (x.token) headers.authorization = `Bearer ${x.token}`;
    let payload: any = undefined;
    if (x.json !== undefined) payload = x.json; else if (x.data !== undefined) { payload = x.data; headers["content-type"] ??= "application/octet-stream"; }
    const res = await core.app.inject({ method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers, payload, remoteAddress: x.ip ?? "10.0.0.7" });
    let body: any; try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* binary */ }
    return { status: res.statusCode, body, text: res.body, raw: res.rawPayload, headers: res.headers };
  };
  const call: any = async (m: string, p: string, x: any = {}) => { const r = await req(m, p, { token: x.token, json: x.body, ip: x.ip }); return { status: r.status, body: r.body, text: r.text }; };
  const b = await call("GET", "/__netting/bootstrap");
  return { core, dataDir, hs, clock, adminToken: b.body.token, adminUserId: b.body.userId, call, url, disk: base.disk, req, speech } as any;
}
export async function closeVoice() {
  const cores: any[] = (globalThis as any).__v2cores ?? [];
  while (cores.length) await cores.pop().close();
}

export const AUDIO = "[[synthetic m4a bytes #1]]"; // ASCII so POST /files (UTF-8 text body) stores it unchanged
export const post = (env: VEnv, token: string, body: unknown, key?: string) =>
  env.req("POST", "/transcribe", { token, headers: key ? { "idempotency-key": key } : {}, json: body });
export const getJob = (env: VEnv, token: string, id: string) => env.req("GET", `/jobs/${id}`, { token });
export async function waitJob(env: VEnv, token: string, id: string, want: string[], ms = 3000) {
  const end = Date.now() + ms; let last: any;
  while (Date.now() < end) { last = (await getJob(env, token, id)).body; if (want.includes(last?.state)) return last; await sleepMs(10); }
  throw new Error(`job ${id} not in ${want} within ${ms} ms; last ${JSON.stringify(last)}`);
}
export const byPath = (env: VEnv, token: string, p: string) => env.req("GET", `/files/by-path?path=${encodeURIComponent(p)}`, { token });
