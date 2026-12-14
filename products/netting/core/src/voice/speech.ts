// SPDX-License-Identifier: AGPL-3.0-only
// V1: GET /api/v1/speech/status (scope `voice`), proxied to the speech adapter. Service down -> 200 all null (A, TEST-CONTRACT V1).
import type { FastifyInstance, FastifyRequest } from "fastify";
import { HttpError } from "../identity";
import { SPEECH_DOWN, type SpeechAdapter, type SpeechStatus } from "../adapters/speech";

export interface SpeechDeps {
  speech: SpeechAdapter;
  timeoutMs?: number;
}

const idOrNull = (v: unknown): string | null | undefined => (v === null ? null : typeof v === "string" ? v : undefined);

/** Keeps exactly the five known fields; any wrong type means the answer is garbage (undefined). */
export function sanitizeStatus(raw: unknown): SpeechStatus | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const stt = idOrNull(r.stt), tts = idOrNull(r.tts), vad = idOrNull(r.vad);
  if (stt === undefined || tts === undefined || vad === undefined || typeof r.agent !== "boolean") return undefined;
  let gpu: SpeechStatus["gpu"];
  if (r.gpu === null) gpu = null;
  else if (r.gpu && typeof r.gpu === "object" && !Array.isArray(r.gpu)) {
    const g = r.gpu as Record<string, unknown>;
    if (typeof g.name !== "string" || typeof g.vramTotal !== "number" || !Number.isFinite(g.vramTotal)) return undefined;
    gpu = { name: g.name, vramTotal: g.vramTotal };
  } else return undefined;
  return { stt, tts, vad, agent: r.agent, gpu };
}

export function createSpeech(deps: SpeechDeps) {
  const timeoutMs = deps.timeoutMs ?? 2000;

  function need(req: FastifyRequest) {
    const a = req.auth;
    if (!a) throw new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
    if (!a.scopes.includes("voice")) throw new HttpError(403, "forbidden", "This device lacks the scope or role for this call");
    return a;
  }

  async function read(): Promise<SpeechStatus> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const raw = await Promise.race([
        Promise.resolve().then(() => deps.speech.status()),
        new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error("speech timeout")), timeoutMs); }),
      ]);
      return sanitizeStatus(raw) ?? { ...SPEECH_DOWN };
    } catch {
      return { ...SPEECH_DOWN }; // (A) down is a normal state: 200, no internals in the body
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return {
    register(app: FastifyInstance) {
      app.get("/api/v1/speech/status", async (req) => { need(req); return read(); });
    },
  };
}
