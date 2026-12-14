// SPDX-License-Identifier: AGPL-3.0-only
// V4: /api/v1/voice/sessions (scope `voice`, per user). The speech service owns the live WebRTC session and pipeline;
// core checks the caller, the file and the body, then relays SDP and mode to the speech adapter only. No audio passes core.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { HttpError } from "../identity";
import type { SpeechAdapter } from "../adapters/speech";
import { checkPath } from "../files/paths";

export const VOICE_MODES = new Set(["call", "push_to_talk"]);

export interface SessionFiles {
  readByPath(userId: string, path: string): { kind: "folder" } | { kind: "file"; bytes: Buffer } | undefined;
}

export interface VoiceSessionDeps {
  speech: SpeechAdapter;
  files: SessionFiles;
}

interface Session { id: string; userId: string; path: string; mode: string; ended: boolean }

const unavailable = () => new HttpError(503, "speech_unavailable", "The speech service is not available");
const isObj = (b: unknown): b is Record<string, unknown> => !!b && typeof b === "object" && !Array.isArray(b);

export function createVoiceSessions(deps: VoiceSessionDeps) {
  const sessions = new Map<string, Session>();
  const sp = deps.speech;

  function need(req: FastifyRequest) {
    const a = req.auth;
    if (!a) throw new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
    if (!a.scopes.includes("voice")) throw new HttpError(403, "forbidden", "This device lacks the scope or role for this call");
    return a;
  }

  function own(req: FastifyRequest<{ Params: { id: string } }>): Session {
    const a = need(req);
    const s = sessions.get(req.params.id);
    if (!s || s.userId !== a.user.id) throw new HttpError(404, "not_found", "Voice session not found");
    return s;
  }

  async function relay<T>(fn: (() => Promise<T>) | undefined): Promise<T> {
    if (!fn) throw unavailable();
    try { return await fn(); } catch { throw unavailable(); }
  }

  return {
    register(app: FastifyInstance) {
      app.post("/api/v1/voice/sessions", async (req, reply) => {
        const a = need(req);
        const b = req.body;
        if (!isObj(b)) throw new HttpError(400, "bad_request", "Body must be { kind, path, mode }");
        if (b.kind !== "talkthrough") throw new HttpError(400, "bad_kind", "kind must be talkthrough");
        const path = checkPath(b.path);
        if (!path) throw new HttpError(400, "bad_path", "Invalid path");
        if (typeof b.mode !== "string" || !VOICE_MODES.has(b.mode)) throw new HttpError(400, "bad_mode", "mode must be call or push_to_talk");
        const got = deps.files.readByPath(a.user.id, path);
        if (!got) throw new HttpError(404, "not_found", "File not found");
        if (got.kind === "folder") throw new HttpError(400, "not_a_file", "The path is a folder");
        const mode = b.mode;
        const r = await relay(sp.voiceCreate && (() => sp.voiceCreate!({ mode, path, userId: a.user.id })));
        if (!isObj(r) || typeof r.sessionId !== "string" || !r.sessionId || sessions.has(r.sessionId)) throw unavailable();
        sessions.set(r.sessionId, { id: r.sessionId, userId: a.user.id, path, mode, ended: false });
        return reply.code(201).send({ sessionId: r.sessionId, webrtcOffer: r.webrtcOffer });
      });

      app.post<{ Params: { id: string } }>("/api/v1/voice/sessions/:id/answer", async (req, reply) => {
        const s = own(req);
        const b = req.body;
        const w = isObj(b) ? b.webrtcAnswer : undefined; // V8 `WebrtcAnswer` (A): { type: "answer", sdp }
        if (!isObj(w) || w.type !== "answer" || typeof w.sdp !== "string" || !w.sdp) throw new HttpError(400, "bad_request", "Body must be { webrtcAnswer: { type: \"answer\", sdp } }");
        if (s.ended) throw new HttpError(409, "session_ended", "The voice session has ended");
        const sdp = w.sdp;
        await relay(sp.voiceAnswer && (() => sp.voiceAnswer!(s.id, { type: "answer", sdp })));
        return reply.code(204).send();
      });

      app.post<{ Params: { id: string } }>("/api/v1/voice/sessions/:id/mode", async (req, reply) => {
        const s = own(req);
        const b = req.body;
        if (!isObj(b) || typeof b.mode !== "string" || !VOICE_MODES.has(b.mode)) throw new HttpError(400, "bad_mode", "mode must be call or push_to_talk");
        if (s.ended) throw new HttpError(409, "session_ended", "The voice session has ended");
        const mode = b.mode;
        await relay(sp.voiceMode && (() => sp.voiceMode!(s.id, mode)));
        s.mode = mode;
        return reply.code(204).send();
      });

      app.post<{ Params: { id: string } }>("/api/v1/voice/sessions/:id/end", async (req, reply) => {
        const s = own(req);
        if (!s.ended) {
          await relay(sp.voiceEnd && (() => sp.voiceEnd!(s.id)));
          s.ended = true;
        }
        return reply.code(204).send();
      });

      app.get<{ Params: { id: string } }>("/api/v1/voice/sessions/:id", async (req) => {
        const s = own(req);
        const st = await relay(sp.voiceState && (() => sp.voiceState!(s.id)));
        const o: Record<string, unknown> = isObj(st) ? st : {};
        const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
        return {
          sessionId: s.id,
          mode: s.mode,
          state: s.ended || o.state === "ended" ? "ended" : "live",
          currentIssueId: typeof o.currentIssueId === "string" ? o.currentIssueId : null,
          answered: list(o.answered),
          deferred: list(o.deferred),
        };
      });
    },
  };
}
