// SPDX-License-Identifier: AGPL-3.0-only
// V4: /api/v1/voice/sessions (scope `voice`, per user). The speech service owns the live WebRTC session and pipeline;
// core checks the caller, the file and the body, then relays SDP and mode to the speech adapter only. No audio passes core.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { HttpError } from "../identity";
import type { SpeechAdapter } from "../adapters/speech";
import { checkPath } from "../files/paths";
import { createTalkthrough, type Talkthrough } from "./agent";
import { extractIssues } from "./issues";

export const VOICE_MODES = new Set(["call", "push_to_talk"]);

export interface SessionFiles {
  readByPath(userId: string, path: string): { kind: "folder" } | { kind: "file"; bytes: Buffer } | undefined;
  /** V6: the file with its version, and a write guarded by If-Match (rejects with status 412). */
  readVersionByPath?(userId: string, path: string): { bytes: Buffer; version: number } | undefined;
  writeIfMatch?(c: { userId: string; deviceId: string }, path: string, data: Buffer, ifMatch: number): { version: number };
}

/** V6: the NT09 router, for `voice.turn` and the V5 `voice.extract-issues` fallback. */
export interface SessionAi {
  hasConfig(userId: string): boolean;
  run(who: { userId: string; deviceId: string }, action: "voice.turn" | "voice.extract-issues", input: unknown, app: string): AsyncIterable<string>;
}

export interface VoiceSessionDeps {
  speech: SpeechAdapter;
  files: SessionFiles;
  ai?: SessionAi;
  clock?: { now(): number };
}

export const MAX_TURN_CHARS = 2000; // (A)

interface Session { id: string; userId: string; deviceId: string; path: string; mode: string; ended: boolean; agent?: Talkthrough; busy?: Promise<unknown> }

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

  /** V6: the talk-through agent for a session, built on first use from the session's file (V5 extract, NT06 store, NT09 AI). */
  async function buildAgent(s: Session): Promise<Talkthrough> {
    const who = { userId: s.userId, deviceId: s.deviceId };
    const files = deps.files;
    const readFile = () => {
      const f = files.readVersionByPath?.(s.userId, s.path);
      if (!f) throw new HttpError(404, "not_found", "File not found");
      return f;
    };
    const aiRun = async (action: "voice.turn" | "voice.extract-issues", input: unknown) => {
      const r = deps.ai;
      if (!r || !r.hasConfig(s.userId)) throw new Error("No AI service configured");
      let out = "";
      for await (const c of r.run(who, action, input, "voice")) out += c;
      return out;
    };
    const f = readFile();
    let issues: Awaited<ReturnType<typeof extractIssues>> = [];
    try {
      issues = await extractIssues(f.bytes.toString("utf8"), deps.ai?.hasConfig(s.userId) ? { ai: { run: (r) => aiRun(r.action, r.input) } } : {});
    } catch { issues = []; }
    return createTalkthrough({
      issues,
      ai: { run: (r) => aiRun(r.action, r.input) },
      clock: deps.clock ?? { now: () => Date.now() },
      mode: s.mode as "call" | "push_to_talk",
      store: {
        async read() { const x = readFile(); return { text: x.bytes.toString("utf8"), version: x.version }; },
        async write(text, ifMatch) {
          if (!files.writeIfMatch) throw new Error("The file store cannot write");
          return { version: files.writeIfMatch(who, s.path, Buffer.from(text, "utf8"), ifMatch).version };
        },
      },
    });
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
        sessions.set(r.sessionId, { id: r.sessionId, userId: a.user.id, deviceId: a.device.id, path, mode, ended: false });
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
        if (s.agent) await s.agent.setMode(mode as "call" | "push_to_talk");
        return reply.code(204).send();
      });

      app.post<{ Params: { id: string } }>("/api/v1/voice/sessions/:id/turn", async (req) => {
        const s = own(req);
        if (s.ended) throw new HttpError(409, "session_ended", "The voice session has ended");
        const b = req.body;
        const text = isObj(b) ? b.text : undefined;
        if (typeof text !== "string" || text.length > MAX_TURN_CHARS) throw new HttpError(400, "bad_request", `Body must be { text } (a string of at most ${MAX_TURN_CHARS} characters)`);
        if (s.mode !== "push_to_talk") throw new HttpError(409, "wrong_mode", "Text turns are for Push to talk; Call mode speaks over WebRTC");
        // One turn at a time per session: turns queue behind each other.
        const run = (s.busy ?? Promise.resolve()).catch(() => {}).then(async () => {
          const first = !s.agent;
          const agent = s.agent ?? (s.agent = await buildAgent(s));
          const out = first || !agent.started ? await agent.start() : await agent.turn(text);
          return { replies: out.replies, state: agent.state() };
        });
        s.busy = run;
        return run;
      });

      app.post<{ Params: { id: string } }>("/api/v1/voice/sessions/:id/end", async (req, reply) => {
        const s = own(req);
        // r2 B1: write confirmed answers still pending (best effort; a failure keeps them for the next end).
        const agent = s.agent;
        if (agent) {
          const flush = (s.busy ?? Promise.resolve()).catch(() => {}).then(() => agent.flush());
          s.busy = flush;
          await flush.catch(() => {});
        }
        if (!s.ended) {
          await relay(sp.voiceEnd && (() => sp.voiceEnd!(s.id)));
          s.ended = true;
        }
        return reply.code(204).send();
      });

      app.get<{ Params: { id: string } }>("/api/v1/voice/sessions/:id", async (req) => {
        const s = own(req);
        const st = await relay(sp.voiceState && (() => sp.voiceState!(s.id)));
        const o: Record<string, unknown> = isObj(st) ? { ...st } : {};
        if (s.agent) { const a = s.agent.state(); o.currentIssueId = a.currentIssueId; o.answered = a.answered; o.deferred = a.deferred; }
        // r2 B1 (A): unwritten PendingWrites, without the answer text.
        const pending = s.agent ? s.agent.pending().filter((p) => !p.written).map(({ text: _t, ...p }) => p) : [];
        const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
        return {
          sessionId: s.id,
          mode: s.mode,
          state: s.ended || o.state === "ended" ? "ended" : "live",
          currentIssueId: typeof o.currentIssueId === "string" ? o.currentIssueId : null,
          answered: list(o.answered),
          deferred: list(o.deferred),
          pending,
        };
      });
    },
  };
}
