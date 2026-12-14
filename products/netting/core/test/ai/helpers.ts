// SPDX-License-Identifier: AGPL-3.0-only
// Shared helpers for the NT09 AI router tests. Synthetic data only; no real AI service or key. See TEST-CONTRACT.md "NT09".
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../../src/server";
import { closeAll as closeCores, addUser, pairDevice, fakeHeadscale, fakeClock, type Env } from "../identity/helpers";

export { closeCores as closeAll, addUser, pairDevice, dataDirBytes } from "../identity/helpers";
export const ACTIONS = [
  "frag.ask", "distill.summarize", "distill.extract-actions", "distill.condense-frag",
  "distill.suggest-title-tags", "distill.selection", "voice.extract-issues", "voice.turn",
];

export interface AiCall { kind: string; model: string; endpoint?: string; apiKey: string; action: string; input: unknown; signal?: AbortSignal }
export interface Gate { release(): void }

/** Recording fake AI service. Replies `reply-<kind>:` + chunks. With `hold` set, each run waits for release() before yielding. */
export class FakeAiService {
  calls: AiCall[] = [];
  tests: any[] = [];
  active = 0;
  maxActive = 0;
  hold = false;
  gates: Gate[] = [];
  chunks = ["alpha ", "beta ", "gamma"];
  usage = { tokensIn: 11, tokensOut: 7 };
  testResult: { ok: boolean; message?: string } = { ok: true };
  run(req: AiCall) {
    const self = this;
    const it: AsyncIterable<string> & { usage?: { tokensIn: number; tokensOut: number } } = {
      async *[Symbol.asyncIterator]() {
        self.calls.push(req);
        self.active++; self.maxActive = Math.max(self.maxActive, self.active);
        try {
          if (self.hold) await new Promise<void>((res) => self.gates.push({ release: res }));
          for (const c of self.chunks) yield `${req.kind}:${c}`;
          it.usage = self.usage;
        } finally { self.active--; }
      },
    };
    return it;
  }
  async test(cfg: any) { this.tests.push(cfg); return this.testResult; }
  releaseAll() { while (this.gates.length) this.gates.shift()!.release(); }
}

export class FakeSecrets {
  store = new Map<string, string>();
  async get(ref: string) { return this.store.get(ref); }
  async put(ref: string, value: string) { this.store.set(ref, value); }
}

export interface AiEnv extends Env {
  ai: FakeAiService;
  secrets: FakeSecrets;
  log: any[];
  userA: string; userB: string;
  tokA: string; tokB: string;
}

export async function startAi(o: { dataDir?: string } = {}): Promise<AiEnv> {
  const dataDir = o.dataDir ?? mkdtempSync(join(tmpdir(), "nt09-"));
  const ai = new FakeAiService(), secrets = new FakeSecrets(), log: any[] = [];
  const hs = fakeHeadscale(), clock = fakeClock();
  const core = createCore({
    dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true,
    adapters: { headscale: hs, ai, secrets }, clock, aiLog: (e: unknown) => log.push(e),
  } as any);
  await core.listen();
  // register for closeAll via identity helpers' list is private; close in tests with env.core.close() through closers
  closers.push(() => core.close());
  const call: Env["call"] = async (method, path, opts = {}) => {
    const headers: Record<string, string> = {};
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    const res = await core.app.inject({
      method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers,
      payload: opts.body === undefined ? undefined : (opts.body as any), remoteAddress: opts.ip ?? "10.0.0.7",
    });
    let body: any; try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* streamed text */ }
    return { status: res.statusCode, body, text: res.body };
  };
  const b = await call("GET", "/__netting/bootstrap");
  const env = { core, dataDir, hs, clock, adminToken: b.body.token, adminUserId: b.body.userId, call, ai, secrets, log } as any as AiEnv;
  env.userA = await addUser(env, "[member-1]"); env.userB = await addUser(env, "[member-2]");
  env.tokA = (await pairDevice(env, env.userA, { name: "[pc-1]" })).token;
  env.tokB = (await pairDevice(env, env.userB, { name: "[pc-2]" })).token;
  return env;
}
const closers: Array<() => Promise<void>> = [];
export async function closeEnvs() { while (closers.length) await closers.pop()!(); await closeCores(); }

export const FAKE_KEY_A = "test-key-not-real-A";
export const FAKE_KEY_B = "test-key-not-real-B";
export async function configure(env: AiEnv, token: string, body: Record<string, unknown>) {
  return env.call("PUT", "/ai/config", { token, body });
}
export const claudeCfg = { kind: "claude", model: "model-x", apiKey: FAKE_KEY_A };
export const localCfg = { kind: "local", model: "model-local", endpoint: "http://[local-endpoint]/v1", apiKey: FAKE_KEY_B };
export const run = (env: AiEnv, token: string, action = "frag.ask", input: unknown = "synthetic question 1", extra: object = {}) =>
  env.call("POST", "/ai/run", { token, body: { action, input, stream: true, ...extra } });
export async function until(cond: () => boolean, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) { if (Date.now() - t0 > ms) throw new Error("timeout waiting for condition"); await new Promise((r) => setTimeout(r, 10)); }
}
