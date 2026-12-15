// SPDX-License-Identifier: AGPL-3.0-only
// V4: /api/v1/voice/sessions (scope `voice`, per user). The speech service owns the live WebRTC session and pipeline;
// core checks the caller, the file and the body, then relays SDP and mode to the speech adapter only. No audio passes core.
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { HttpError } from "../identity";
import type { SpeechAdapter } from "../adapters/speech";
import { checkPath } from "../files/paths";
import { createTalkthrough, type Talkthrough } from "./agent";
import { extractIssues, type IssueEntry } from "./issues";
import { chainFrom, chainJson, newChain, writeRecord, type Chain, type RecordFiles, type RecordStore } from "./record";

export const VOICE_MODES = new Set(["call", "push_to_talk"]);

export interface SessionFiles {
  readByPath(userId: string, path: string): { kind: "folder" } | { kind: "file"; bytes: Buffer } | undefined;
  /** V6: the file with its version, and a write guarded by If-Match (rejects with status 412). */
  readVersionByPath?(userId: string, path: string): { bytes: Buffer; version: number } | undefined;
  writeIfMatch?(c: { userId: string; deviceId: string }, path: string, data: Buffer, ifMatch: number): { version: number };
  /** V7: writes the Frag `.jolt` into the user's Shared store. */
  writeByPath?: RecordFiles["writeByPath"];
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
  /** V7: the NT08 store's core-only `voice` records. */
  records?: RecordStore;
  /** V7 r2: core's SQLite, where the talk-through state lives (survives a restart). */
  db?: () => DatabaseSync;
}

/** V7 r2: one row per call (snapshot with answers, deferred, order, PendingWrites) and one per talk-through chain (no audio). */
export function ensureVoiceTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS voice_calls (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, device_id TEXT NOT NULL, path TEXT NOT NULL, mode TEXT NOT NULL,
      ended INTEGER NOT NULL, recorded INTEGER NOT NULL, resumed_by TEXT, chain_id TEXT NOT NULL, leg INTEGER NOT NULL, snapshot TEXT);
    CREATE TABLE IF NOT EXISTS voice_chains (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, data TEXT NOT NULL);
  `);
}

export const MAX_TURN_CHARS = 2000; // (A)

interface Session {
  id: string; userId: string; deviceId: string; path: string; mode: string; ended: boolean; agent?: Talkthrough; busy?: Promise<unknown>;
  /** V7: the talk-through this call belongs to, the issues it walks, the dropped call's snapshot, whether this call is recorded. */
  chain: Chain; issues?: IssueEntry[]; snapshot?: unknown; recorded?: Promise<void>; resumedBy?: string;
  /** V7 r2: this call's number in the chain (1 = first call). */
  leg: number; done?: boolean;
  /** NR6-7: when the session was created (core clock) and whether the client answered the offer. */
  createdAt?: number; answered?: boolean;
}

/** NR6-7 (A): a session with no /answer after this long is ended and dropped from memory. */
export const VOICE_UNANSWERED_TIMEOUT_MS = 10 * 60_000;

const unavailable = () => new HttpError(503, "speech_unavailable", "The speech service is not available");
const isObj = (b: unknown): b is Record<string, unknown> => !!b && typeof b === "object" && !Array.isArray(b);

export function createVoiceSessions(deps: VoiceSessionDeps) {
  const sessions = new Map<string, Session>();
  const chains = new Map<string, Chain>();
  const sp = deps.speech;

  /** V7 r2: writes the call and its chain to SQLite (on create, every turn, flush, end, record and resume). */
  function persist(s: Session) {
    const db = deps.db?.();
    if (!db) return;
    const snap = s.agent ? s.agent.snapshot() : s.snapshot;
    db.prepare(`INSERT OR REPLACE INTO voice_calls (id, user_id, device_id, path, mode, ended, recorded, resumed_by, chain_id, leg, snapshot)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(s.id, s.userId, s.deviceId, s.path, s.mode, s.ended ? 1 : 0, s.done ? 1 : 0,
      s.resumedBy ?? null, s.chain.id, s.leg, snap === undefined ? null : JSON.stringify(snap));
    db.prepare("INSERT OR REPLACE INTO voice_chains (id, user_id, data) VALUES (?, ?, ?)").run(s.chain.id, s.userId, chainJson(s.chain));
  }
  /** V7 r2: a call from memory, or from SQLite after a restart. */
  function find(id: string): Session | undefined {
    const m = sessions.get(id);
    if (m) return m;
    let db: DatabaseSync | undefined;
    try { db = deps.db?.(); } catch { return undefined; }
    if (!db) return undefined;
    const r = db.prepare("SELECT * FROM voice_calls WHERE id = ?").get(id) as Record<string, any> | undefined;
    if (!r) return undefined;
    let chain = chains.get(r.chain_id);
    if (!chain) {
      const c = db.prepare("SELECT data FROM voice_chains WHERE id = ?").get(r.chain_id) as { data: string } | undefined;
      chain = c ? chainFrom(r.chain_id, c.data) : { ...newChain(), id: r.chain_id };
      chains.set(chain.id, chain);
    }
    const s: Session = { id: r.id, userId: r.user_id, deviceId: r.device_id, path: r.path, mode: r.mode, ended: !!r.ended, chain, leg: r.leg,
      ...(r.snapshot ? { snapshot: JSON.parse(r.snapshot) } : {}), ...(r.resumed_by ? { resumedBy: r.resumed_by } : {}) };
    if (r.recorded) { s.done = true; s.recorded = Promise.resolve(); }
    sessions.set(s.id, s);
    return s;
  }

  function need(req: FastifyRequest) {
    const a = req.auth;
    if (!a) throw new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
    if (!a.scopes.includes("voice")) throw new HttpError(403, "forbidden", "This device lacks the scope or role for this call");
    return a;
  }

  function own(req: FastifyRequest<{ Params: { id: string } }>): Session {
    const a = need(req);
    const s = find(req.params.id);
    if (!s || s.userId !== a.user.id) throw new HttpError(404, "not_found", "Voice session not found");
    return s;
  }

  /** V6: the talk-through agent for a session, built on first use from the session's file (V5 extract, NT06 store, NT09 AI). */
  const clock = deps.clock ?? { now: () => Date.now() };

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
    s.issues = issues;
    return createTalkthrough({
      ...(s.snapshot !== undefined ? { snapshot: s.snapshot } : {}),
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

  /** V7: records this call once (audio fetched once), then writes the chain's `.jolt` and record. A failure never fails /end. */
  function record(s: Session): Promise<void> {
    s.recorded ??= (async () => {
      await (s.busy ?? Promise.resolve()).catch(() => {});
      const files = deps.files, records = deps.records;
      if (!files.writeByPath || !records) return;
      try {
        if (sp.voiceAudio) { s.chain.audio.set(s.leg, Buffer.from(await sp.voiceAudio(s.id))); s.chain.audioLegs.push(s.leg); }
      } catch { /* recorded without audio */ }
      try {
        let issues = s.issues;
        if (!issues) {
          const f = files.readVersionByPath?.(s.userId, s.path);
          try { issues = f ? await extractIssues(f.bytes.toString("utf8"), {}) : []; } catch { issues = []; }
        }
        const snap = (s.agent?.snapshot() ?? s.snapshot ?? {}) as { answers?: Array<[number, { answer: string; note?: string }]>; deferred?: number[] };
        const who = { userId: s.userId, deviceId: s.deviceId };
        await writeRecord({
          who, issuesPath: s.path, issues, chain: s.chain, now: clock.now(), files: { writeByPath: files.writeByPath, readByPath: (u, p) => files.readByPath(u, p) }, records,
          view: { answers: snap.answers ?? [], deferred: snap.deferred ?? [] },
        });
      } catch { /* (A) the record is best effort; the call has ended either way */ }
      s.done = true;
      try { persist(s); } catch { /* best effort */ }
    })();
    return s.recorded;
  }

  /** NR6-7: ends and drops sessions never answered within the timeout. The SQLite row stays. */
  function sweep(): void {
    const now = clock.now();
    for (const s of [...sessions.values()]) {
      if (s.answered || s.ended || s.createdAt === undefined) continue;
      if (now - s.createdAt < VOICE_UNANSWERED_TIMEOUT_MS) continue;
      sessions.delete(s.id);
      s.ended = true;
      try { persist(s); } catch { /* best effort */ }
      if (sp.voiceEnd) sp.voiceEnd(s.id).catch(() => { /* the speech service may already be gone */ });
    }
  }

  async function relay<T>(fn: (() => Promise<T>) | undefined): Promise<T> {
    if (!fn) throw unavailable();
    try { return await fn(); } catch { throw unavailable(); }
  }

  return {
    /** NR6-7: in-memory sessions only. */
    size: () => sessions.size,
    sweep,
    register(app: FastifyInstance) {
      app.post("/api/v1/voice/sessions", async (req, reply) => {
        const a = need(req);
        sweep();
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
        let prev: Session | undefined;
        if (b.resumeFrom !== undefined) {
          if (typeof b.resumeFrom !== "string") throw new HttpError(400, "bad_request", "resumeFrom must be a voice session id");
          prev = find(b.resumeFrom);
          if (!prev || prev.userId !== a.user.id) throw new HttpError(404, "not_found", "Voice session not found");
          const st = prev.ended || prev.resumedBy ? undefined : await relay(sp.voiceState && (() => sp.voiceState!(prev!.id)));
          if (!isObj(st) || st.state !== "dropped") throw new HttpError(409, "not_resumable", "Only a dropped call can be resumed");
          if (prev.path !== path) throw new HttpError(400, "bad_path", "A resume must use the dropped session's file");
        }
        const r = await relay(sp.voiceCreate && (() => sp.voiceCreate!({ mode, path, userId: a.user.id })));
        if (!isObj(r) || typeof r.sessionId !== "string" || !r.sessionId || find(r.sessionId)) throw unavailable();
        const chain = prev?.chain ?? newChain();
        chains.set(chain.id, chain);
        const next: Session = { id: r.sessionId, userId: a.user.id, deviceId: a.device.id, path, mode, ended: false, chain, leg: ++chain.calls, createdAt: clock.now() };
        if (prev) {
          prev.resumedBy = next.id;
          await (prev.busy ?? Promise.resolve()).catch(() => {});
          next.snapshot = prev.agent?.snapshot() ?? prev.snapshot;
          sessions.set(r.sessionId, next);
          persist(next); persist(prev);
          await record(prev); // the dropped call is recorded; the resumed call's end updates the same record
        }
        sessions.set(r.sessionId, next);
        persist(next);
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
        s.answered = true;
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
          if (first) await agent.flush(); // V7: a resumed call retries the dropped one's PendingWrites once
          if (text) s.chain.transcript.push(`**You:** ${text}`);
          for (const r of out.replies) s.chain.transcript.push(`**Agent:** ${r}`);
          const at = new Date(clock.now()).toISOString();
          for (const n of agent.state().answered) if (!s.chain.confirmedAt.has(Number(n))) s.chain.confirmedAt.set(Number(n), at);
          persist(s); // V7 r2: every confirmed answer and state change is in SQLite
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
        persist(s);
        await record(s);
        // NR6-7: drop it from memory (the SQLite row stays, so GET still finds it). A call whose PendingWrites are still
        // unwritten (store down) stays, so a later /end can flush them (V6 r2 B1); the next clean /end drops it.
        if (!s.agent || s.agent.pending().every((p) => p.written)) sessions.delete(s.id);
        return reply.code(204).send();
      });

      app.get<{ Params: { id: string } }>("/api/v1/voice/sessions/:id", async (req) => {
        const s = own(req);
        const st = await relay(sp.voiceState && (() => sp.voiceState!(s.id)));
        const o: Record<string, unknown> = isObj(st) ? { ...st } : {};
        const snap = s.snapshot as { answers?: Array<[number, unknown]>; deferred?: number[] } | undefined;
        if (!s.agent && snap && Array.isArray(snap.answers)) { // V7 r2: after a restart, what the stored snapshot kept
          const ans = new Set(snap.answers.map(([n]) => n));
          o.answered = [...ans].map(String);
          o.deferred = (snap.deferred ?? []).filter((n) => !ans.has(n)).map(String);
        }
        if (s.agent) { const a = s.agent.state(); o.currentIssueId = a.currentIssueId; o.answered = a.answered; o.deferred = a.deferred; }
        // r2 B1 (A): unwritten PendingWrites, without the answer text.
        const pending = s.agent ? s.agent.pending().filter((p) => !p.written).map(({ text: _t, ...p }) => p) : [];
        const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
        return {
          sessionId: s.id,
          mode: s.mode,
          state: s.ended || o.state === "ended" ? "ended" : o.state === "dropped" ? "dropped" : "live",
          currentIssueId: typeof o.currentIssueId === "string" ? o.currentIssueId : null,
          answered: list(o.answered),
          deferred: list(o.deferred),
          fragSessionId: s.chain.fragId ?? null,
          pending,
        };
      });
    },
  };
}
