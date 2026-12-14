// SPDX-License-Identifier: AGPL-3.0-only
// V2: POST /api/v1/transcribe and GET /api/v1/jobs/{id} (scope `voice`). Reads the source from the caller's NT06 store,
// hands the bytes to the speech adapter only (no other egress), polls it, writes `<name>.transcript.md` through the store
// and publishes `transcript.done` / `transcript.failed` on topic `speech`. Jobs live in memory (A); the transcript file persists.
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { HttpError } from "../identity";
import type { PublishInput } from "../events";
import type { SpeechAdapter, SpeechJobState } from "../adapters/speech";
import { checkPath, nameOf, parentOf } from "../files/paths";

export const AUDIO_EXTS = new Set(["m4a", "webm", "wav", "mp3", "ogg", "opus", "flac", "mp4"]); // (A) same list as the speech service
/** (A) 500 MB, the same cap as the speech service's MAX_AUDIO; checked before any byte is sent. */
export const DEFAULT_MAX_BYTES = 500_000_000;
const LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
const MAX_POLL_ERRORS = 3; // (A) consecutive poll errors before the job fails
const ERR_POLL = "The speech service lost track of this job; submit it again.";
const ERR_WRITE = "The transcript could not be saved.";
const ERR_BAD = "The speech service gave an invalid answer.";

export interface TranscribeFiles {
  readByPath(userId: string, path: string): { kind: "folder" } | { kind: "file"; bytes: Buffer } | undefined;
  writeByPath(c: { userId: string; deviceId: string }, path: string, data: Buffer, sourceApp: string): { id: string; version: number; path: string };
}

export interface TranscribeDeps {
  speech: SpeechAdapter;
  files: TranscribeFiles;
  publish(e: PublishInput): unknown;
  pollMs?: number;
  maxBytes?: number;
}

type State = "queued" | "running" | "done" | "failed";
interface Job {
  id: string; userId: string; deviceId: string; path: string; speechId: string;
  state: State; transcriptPath?: string; error?: string; errors: number; timer?: NodeJS.Timeout;
}

/** "rec/a.b.m4a" -> "rec/a.b.transcript.md" (only the last extension is replaced). */
export function transcriptPathOf(path: string): string {
  const dir = parentOf(path), name = nameOf(path);
  const stem = name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : name;
  return (dir ? dir + "/" : "") + stem + ".transcript.md";
}

const extOf = (name: string) => (name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "");

export function createTranscribe(deps: TranscribeDeps) {
  const pollMs = Math.max(1, deps.pollMs ?? 1000);
  const maxBytes = deps.maxBytes ?? DEFAULT_MAX_BYTES;
  const jobs = new Map<string, Job>();
  const idem = new Map<string, { body: string; jobId: Promise<string> }>(); // `${userId}\0${key}` (A: in memory, like jobs)
  let stopped = false;

  function need(req: FastifyRequest) {
    const a = req.auth;
    if (!a) throw new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
    if (!a.scopes.includes("voice")) throw new HttpError(403, "forbidden", "This device lacks the scope or role for this call");
    return a;
  }

  function finish(j: Job, state: "done" | "failed", extra: { transcriptPath?: string; error?: string }) {
    j.state = state;
    if (extra.transcriptPath) j.transcriptPath = extra.transcriptPath;
    if (extra.error) j.error = extra.error;
    const subject = { kind: "job", id: j.id };
    if (state === "done") deps.publish({ topic: "speech", type: "transcript.done", userId: j.userId, subject, payload: { path: j.path, transcriptPath: j.transcriptPath } });
    else deps.publish({ topic: "speech", type: "transcript.failed", userId: j.userId, subject, payload: { path: j.path, error: j.error } });
  }

  function onState(j: Job, s: SpeechJobState) {
    if (s.state === "queued" || s.state === "running") { j.state = s.state; return false; }
    if (s.state === "failed") {
      const e = typeof s.error === "string" && s.error.trim() ? s.error.slice(0, 300) : "Transcription failed.";
      finish(j, "failed", { error: e });
      return true;
    }
    if (s.state === "done" && typeof s.transcript === "string") {
      const tp = transcriptPathOf(j.path);
      try {
        deps.files.writeByPath({ userId: j.userId, deviceId: j.deviceId }, tp, Buffer.from(s.transcript, "utf8"), "netting-speech");
      } catch {
        finish(j, "failed", { error: ERR_WRITE });
        return true;
      }
      finish(j, "done", { transcriptPath: tp });
      return true;
    }
    finish(j, "failed", { error: ERR_BAD });
    return true;
  }

  function schedule(j: Job) {
    if (stopped) return;
    j.timer = setTimeout(() => { void poll(j); }, pollMs);
    j.timer.unref();
  }

  async function poll(j: Job) {
    j.timer = undefined;
    if (stopped) return;
    let s: SpeechJobState;
    try {
      if (!deps.speech.job) throw new Error("no job()");
      s = await deps.speech.job(j.speechId);
      if (!s || typeof s !== "object") throw new Error("garbage");
      j.errors = 0;
    } catch {
      if (++j.errors >= MAX_POLL_ERRORS) { finish(j, "failed", { error: ERR_POLL }); return; }
      schedule(j); return;
    }
    if (stopped) return;
    if (!onState(j, s)) schedule(j);
  }

  async function start(userId: string, deviceId: string, path: string, language: string | undefined): Promise<string> {
    if (!deps.speech.submit) throw new HttpError(503, "speech_unavailable", "The speech service is not available");
    const got = deps.files.readByPath(userId, path);
    if (!got) throw new HttpError(404, "not_found", "Source file not found");
    if (got.kind === "folder") throw new HttpError(400, "not_a_file", "The source is a folder");
    if (got.bytes.length > maxBytes) throw new HttpError(413, "too_large", "The audio file is over the transcription size limit");
    let speechId: string;
    try {
      speechId = (await deps.speech.submit({ name: nameOf(path), bytes: got.bytes, language })).id;
      if (typeof speechId !== "string" || !speechId) throw new Error("no id");
    } catch {
      throw new HttpError(503, "speech_unavailable", "The speech service is not available");
    }
    const j: Job = { id: randomUUID(), userId, deviceId, path, speechId, state: "queued", errors: 0 };
    jobs.set(j.id, j);
    schedule(j);
    return j.id;
  }

  return {
    register(app: FastifyInstance) {
      app.post("/api/v1/transcribe", async (req, reply) => {
        const a = need(req);
        const b = req.body as { path?: unknown; language?: unknown } | null | undefined;
        if (!b || typeof b !== "object" || Array.isArray(b)) throw new HttpError(400, "bad_request", "Body must be { path, language? }");
        const path = checkPath(b.path);
        if (!path) throw new HttpError(400, "bad_path", "Invalid path");
        if (b.language !== undefined && (typeof b.language !== "string" || !LANG.test(b.language))) {
          throw new HttpError(400, "bad_language", "language must be a language code");
        }
        const language = b.language as string | undefined;
        if (!AUDIO_EXTS.has(extOf(nameOf(path)))) throw new HttpError(400, "unsupported_format", "Not a supported audio file");
        const rawKey = req.headers["idempotency-key"];
        const key = typeof rawKey === "string" && rawKey.length > 0 && rawKey.length <= 200 ? rawKey : undefined;
        const bodyKey = JSON.stringify({ path, language: language ?? null });
        let jobId: string;
        if (key) {
          const k = `${a.user.id}\u0000${key}`;
          const prior = idem.get(k);
          if (prior) {
            if (prior.body !== bodyKey) throw new HttpError(422, "idempotency_mismatch", "This Idempotency-Key was used with a different body");
            jobId = await prior.jobId;
          } else {
            const p = start(a.user.id, a.device.id, path, language);
            idem.set(k, { body: bodyKey, jobId: p });
            try { jobId = await p; } catch (e) { idem.delete(k); throw e; }
          }
        } else jobId = await start(a.user.id, a.device.id, path, language);
        return reply.code(202).send({ jobId });
      });

      app.get<{ Params: { id: string } }>("/api/v1/jobs/:id", async (req) => {
        const a = need(req);
        const j = jobs.get(req.params.id);
        if (!j || j.userId !== a.user.id) throw new HttpError(404, "not_found", "Job not found");
        return {
          id: j.id, state: j.state, path: j.path,
          ...(j.transcriptPath ? { transcriptPath: j.transcriptPath } : {}),
          ...(j.error ? { error: j.error } : {}),
        };
      });
    },
    stop() {
      stopped = true;
      for (const j of jobs.values()) if (j.timer) clearTimeout(j.timer);
    },
  };
}
