// SPDX-License-Identifier: AGPL-3.0-only
// T16: the pure helpers of the audio recorder and its transcription (test/T16-CONTRACT.md "Names used by Vitest"). No microphone, no network.
const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** "audio-YYYY-MM-DD-HHMM.<ext>" in local time; a taken name (case-insensitive) gets "-2", "-3" before the extension. */
export function audioFileName(now: Date, ext: string, taken: Iterable<string>): string {
  const stem = `audio-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  const used = new Set([...taken].map((t) => t.toLowerCase()));
  let name = `${stem}.${ext}`;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${stem}-${n}.${ext}`;
  return name;
}

const FORMATS = [
  { mime: "audio/mp4", ext: "m4a" },
  { mime: "audio/webm;codecs=opus", ext: "webm" },
  { mime: "audio/ogg;codecs=opus", ext: "ogg" },
] as const;
/** The first format the browser records: mp4 (m4a), webm/opus, ogg/opus; none: null. */
export function pickRecorderFormat(isSupported: (mime: string) => boolean): { mime: string; ext: "m4a" | "webm" | "ogg" } | null {
  for (const f of FORMATS) {
    try {
      if (isSupported(f.mime)) return { mime: f.mime, ext: f.ext };
    } catch {
      /* not supported */
    }
  }
  return null;
}

export const audioEmbed = (name: string): string => `![[${name}]]`;
export const isAudioName = (name: string): boolean => /^audio-\d{4}-\d\d-\d\d-\d{4}(-\d+)?\.(m4a|webm|ogg)$/.test(name);
export const isAudioEmbed = (target: string): boolean => /\.(m4a|mp3|wav|ogg|webm|aac|flac)$/i.test(target);
export const transcriptPathOf = (audioPath: string): string => `${audioPath}.transcript.md`;

/** Only a Shared note, a reachable host and a model (A: a Local note's audio never leaves the PC). */
export function canTranscribe(i: { host: boolean; model: string | null; scope: "shared" | "local" }): boolean {
  return i.host === true && typeof i.model === "string" && i.model.length > 0 && i.scope === "shared";
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseTranscribeStatus(raw: unknown): { model: string | null } | null {
  if (!isObj(raw) || !("model" in raw)) return null;
  const m = raw.model;
  if (m === null) return { model: null };
  return typeof m === "string" ? { model: m } : null;
}

export type JobState = "queued" | "running" | "done" | "failed";
export interface TranscribeJob { id: string; state: JobState; path: string; transcriptPath?: string }
const STATES = new Set<string>(["queued", "running", "done", "failed"]);

export function parseJob(raw: unknown): TranscribeJob | null {
  if (!isObj(raw)) return null;
  const { id, state, path, transcriptPath } = raw;
  if (typeof id !== "string" || !id || typeof state !== "string" || !STATES.has(state) || typeof path !== "string" || !path) return null;
  if (transcriptPath !== undefined && typeof transcriptPath !== "string") return null;
  return { id, state: state as JobState, path, ...(typeof transcriptPath === "string" ? { transcriptPath } : {}) };
}

export function chipText(state: JobState): string {
  return state === "queued" ? "Transcribing… queued" : state === "running" ? "Transcribing…" : state === "done" ? "Transcript ready" : "Transcription failed";
}

/** The recorder's failure in words (never the browser's own text). */
export function recorderError(e: { name?: string } | null): string {
  const n = e && typeof e.name === "string" ? e.name : "";
  if (n === "NotAllowedError" || n === "SecurityError") return "Recording needs the microphone, and access to it was denied. Allow the microphone for Distill and try again.";
  if (n === "NotFoundError" || n === "OverconstrainedError") return "No microphone was found. Connect one and try again.";
  if (n === "NotReadableError") return "The microphone is busy or cannot be used right now (another app may be using it).";
  return "The recording could not start.";
}
