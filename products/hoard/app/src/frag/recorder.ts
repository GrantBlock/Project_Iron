// H11: record an audio clip for a Frag note with the browser's MediaRecorder (tap to start, tap to stop, A).
// The clip is the `dataavailable` data (no timeslice); its type comes from the recorder (webm/opus, else mp4/aac,
// whichever `isTypeSupported` says; a bare `audio/webm` without codecs is fine). No real audio leaves the phone
// until Send, and then only through the H2 uploads to Netting core.
import type { UploadInput } from "@hoard/netting-client";

/** Preferred types, in order (webm/opus for Chromium and Firefox, mp4/aac for Safari). */
export const AUDIO_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4"];

/** Record shows only where the browser has MediaRecorder (absent, not disabled, elsewhere). */
export const canRecord = () => typeof MediaRecorder !== "undefined" && typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

/** The first type the recorder supports, or undefined (let the browser choose). */
export function pickAudioType(supported: (t: string) => boolean = (t) => MediaRecorder.isTypeSupported(t)): string | undefined {
  for (const t of AUDIO_TYPES) {
    try {
      if (supported(t)) return t;
    } catch {
      // a browser that throws on the question: try the next
    }
  }
  return undefined;
}

/** `.m4a` for mp4/aac, else `.webm`. */
export const audioExt = (mime: string) => (/mp4|aac|m4a/i.test(mime) ? "m4a" : "webm");

/** `note-<yyyymmdd-hhmmss>.<ext>` (the phone's local time). */
export function clipName(mime: string, at = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}${p(at.getSeconds())}`;
  return `note-${stamp}.${audioExt(mime)}`;
}

/** Elapsed time as `m:ss`. */
export const elapsedText = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export type Clip = UploadInput & { url: string | null };
export type Recording = { stop(): Promise<Clip>; cancel(): void };

/** The message shown when recording cannot start. */
export function recordError(e: unknown): string {
  const name = (e as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "Microphone not allowed. Allow it in the browser settings, then tap Record again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone found on this phone.";
  return "The microphone could not start. Try again.";
}

const objectUrl = (b: Blob) => {
  try {
    return typeof URL.createObjectURL === "function" ? URL.createObjectURL(b) : null;
  } catch {
    return null;
  }
};

/** Ask for the microphone and start recording. Rejects when permission is refused or the recorder cannot start. */
export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const release = () => {
    try {
      for (const t of stream.getTracks?.() ?? []) t.stop();
    } catch {
      // nothing to release
    }
  };
  let rec: MediaRecorder;
  try {
    const type = pickAudioType();
    rec = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream);
  } catch (e) {
    release();
    throw e;
  }
  const chunks: Blob[] = [];
  let resolveStop: ((c: Clip) => void) | null = null;
  let rejectStop: ((e: unknown) => void) | null = null;
  const done = new Promise<Clip>((res, rej) => {
    resolveStop = res;
    rejectStop = rej;
  });
  done.catch(() => undefined);
  rec.addEventListener("dataavailable", (e) => {
    const data = (e as Event & { data?: Blob }).data;
    if (data && data.size > 0) chunks.push(data);
  });
  rec.addEventListener("stop", () => {
    release();
    const mime = chunks[0]?.type || rec.mimeType || "audio/webm";
    const blob = new Blob(chunks, { type: mime });
    if (blob.size === 0) return rejectStop?.(new Error("empty recording"));
    void blob.arrayBuffer().then(
      (buf) => resolveStop?.({ name: clipName(mime), mime, data: new Uint8Array(buf), url: objectUrl(blob) }),
      (err) => rejectStop?.(err),
    );
  });
  try {
    rec.start();
  } catch (e) {
    release();
    throw e;
  }
  return {
    stop() {
      if (rec.state !== "inactive") rec.stop();
      return done;
    },
    cancel() {
      resolveStop = null;
      try {
        if (rec.state !== "inactive") rec.stop();
      } catch {
        // already stopped
      }
      release();
    },
  };
}
