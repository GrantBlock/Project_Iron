// SPDX-License-Identifier: AGPL-3.0-only
// NT09 adapter interfaces (TEST-CONTRACT NT09). Real Claude/OpenAI/local HTTP clients come in a later ticket;
// tests use fakes and never call a real AI service.

export type AiKind = "claude" | "openai" | "local";

export interface AiRunRequest {
  kind: AiKind; model: string; endpoint?: string; apiKey: string;
  action: string; input: unknown; signal?: AbortSignal;
}
export interface AiUsage { tokensIn: number; tokensOut: number }
export type AiStream = AsyncIterable<string> & { usage?: AiUsage };

export interface AiAdapter {
  run(req: AiRunRequest): AiStream;
  test(cfg: { kind: AiKind; model: string; endpoint?: string; apiKey: string }): Promise<{ ok: boolean; message?: string }>;
}

/** Host secret store. Core keeps only the opaque ref in SQLite; the value never touches dataDir. */
export interface SecretsAdapter {
  get(ref: string): Promise<string | undefined>;
  put(ref: string, value: string): Promise<void>;
}

/** Default until a real adapter is wired (A): every call reports the service as unavailable. */
export function noopAi(): AiAdapter {
  return {
    run() {
      return { async *[Symbol.asyncIterator]() { throw new Error("no AI adapter configured"); } };
    },
    async test() { return { ok: false, message: "No AI adapter is configured on this host" }; },
  };
}

/** Default secrets store (A): in memory only, so keys are never written to dataDir. Lost on restart. */
export function memorySecrets(): SecretsAdapter {
  const m = new Map<string, string>();
  return { async get(r) { return m.get(r); }, async put(r, v) { m.set(r, v); } };
}
