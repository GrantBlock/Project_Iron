// H11 transcription (Draft; products/netting/VOICE.md, Transcription row; TEST-CONTRACT "H11 test contract").
//   POST /api/v1/transcribe { path, language? } -> 202 { jobId }   (Idempotency-Key: a replay gets the same jobId)
//   GET  /api/v1/jobs/:jobId -> TranscribeJob { id, path, state, transcriptPath?, error? }   404 not_found
//   GET  /api/v1/uploads/:id -> the bytes of a completed upload (content-type = its mime; Draft, H11)
// Test controls (JSON POST, not logged, cleared by /__fake/reset):
//   POST /__fake/transcribe { text?, delayMs?, hold? }   configures every following POST /transcribe
//   POST /__fake/transcribe/finish { text? }             completes every held job now
//   GET  /__fake/transcribe -> { jobs: [...] }           in creation order
// A job is finished by writing the transcript as a Jolt file (`/Shared/Hoard/Transcripts/<upload name>.txt`,
// text/plain, as POST /__fake/files) and emitting `transcript.done { path, transcriptPath }`. No real audio, no AI.
import { setTimeout } from "node:timers";
import { httpError } from "../http.mjs";
import { nextId } from "../state.mjs";
import { appendEvent } from "./events.mjs";
import { putFile } from "./joltFake.mjs";

export const DEFAULT_TRANSCRIPT = "(fake) transcript";
export const TRANSCRIPTS = "/Shared/Hoard/Transcripts";

/** The path Netting core gives an uploaded file (A, TEST-CONTRACT "H11"). */
export const uploadPath = (up) => `/Frag/uploads/${up.id}/${up.name}`;

const jobsOf = (state) => (state.rt.transcribeJobs ??= []);
const configOf = (state) => (state.rt.transcribe ??= { text: DEFAULT_TRANSCRIPT, delayMs: 0, hold: false });
const publicJob = (j) => ({ id: j.id, path: j.path, state: j.state, ...(j.transcriptPath ? { transcriptPath: j.transcriptPath } : {}), ...(j.error ? { error: j.error } : {}) });
const safeFileName = (name) => String(name).replace(/[/\\\0]/g, "_").replace(/^\.+$/, "_");

/** Write the transcript file, mark the job done and emit `transcript.done`. */
function finish(state, job, text) {
  if (job.state === "done") return;
  const f = putFile(state, job.transcriptPath, "text/plain", Buffer.from(text, "utf8"));
  job.state = "done";
  appendEvent(state, "file.changed", { id: f.id, path: f.path, etag: f.etag });
  appendEvent(state, "transcript.done", { path: job.path, transcriptPath: job.transcriptPath });
}

/** @type {import("../router.mjs").Route[]} */
export const transcribeRoutes = [
  {
    method: "POST",
    path: "/api/v1/transcribe",
    handle: async ({ state, json, body, effect, key }) => {
      const b = (await body()) ?? {};
      if (typeof b.path !== "string" || !b.path) throw httpError(400, "bad_request", "path is required");
      if (b.language !== undefined && typeof b.language !== "string") throw httpError(400, "bad_request", "language must be a string");
      const up = Object.values(state.uploads).find((u) => u.complete && uploadPath(u) === b.path);
      if (!up) throw httpError(404, "not_found", "no completed upload at that path");
      const cfg = configOf(state);
      const job = {
        id: nextId(state, "job"),
        path: b.path,
        language: b.language ?? null,
        state: cfg.hold ? "queued" : "running",
        transcriptPath: `${TRANSCRIPTS}/${safeFileName(up.name)}.txt`,
        createdAt: new Date().toISOString(),
        idempotencyKey: key,
        text: cfg.text,
      };
      jobsOf(state).push(job);
      effect("transcribe", job.id);
      json(202, { jobId: job.id });
      if (!cfg.hold) {
        const timers = (state.rt.timers ??= new Set());
        const t = setTimeout(() => {
          timers.delete(t);
          finish(state, job, job.text);
        }, cfg.delayMs);
        timers.add(t);
      }
    },
  },
  {
    method: "GET",
    path: "/api/v1/jobs/:id",
    handle: ({ state, params, json }) => {
      const job = jobsOf(state).find((j) => j.id === params.id);
      if (!job) throw httpError(404, "not_found", "no such job");
      json(200, publicJob(job));
    },
  },
  {
    method: "GET",
    path: "/api/v1/uploads/:id",
    handle: ({ state, params, res }) => {
      const up = state.uploads[params.id];
      const bytes = state.rt.uploadBytes?.[params.id];
      if (!up || !up.complete || !bytes) throw httpError(404, "not_found", "no completed upload with that id");
      res.writeHead(200, { "content-type": up.mime || "application/octet-stream", "content-length": bytes.length, "cache-control": "private, no-store" });
      res.end(bytes);
    },
  },
];

/** @type {import("../router.mjs").Route[]} */
export const transcribeControlRoutes = [
  {
    method: "POST",
    path: "/__fake/transcribe",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      const cfg = configOf(state);
      if (b.text !== undefined) cfg.text = String(b.text);
      if (b.delayMs !== undefined) cfg.delayMs = Math.max(0, Number(b.delayMs) || 0);
      if (b.hold !== undefined) cfg.hold = !!b.hold;
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/transcribe/finish",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      for (const job of jobsOf(state)) {
        if (job.state === "done" || job.state === "failed") continue;
        finish(state, job, typeof b.text === "string" ? b.text : job.text);
      }
      json(200, { ok: true });
    },
  },
  {
    method: "GET",
    path: "/__fake/transcribe",
    handle: ({ state, json }) =>
      json(200, {
        jobs: jobsOf(state).map((j) => ({ id: j.id, path: j.path, language: j.language, state: j.state, transcriptPath: j.transcriptPath ?? null, createdAt: j.createdAt, idempotencyKey: j.idempotencyKey })),
      }),
  },
];
