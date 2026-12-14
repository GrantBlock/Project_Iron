import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { hoardState } from "../helpers";
import { fakeLog, fakePost } from "./pair";

// H11 shared helpers (Lydia). Selectors and fake controls: TEST-CONTRACT.md, "H11 test contract".
// No real microphone: `installFakeRecorder` replaces MediaRecorder and getUserMedia before the app loads.

export type RecorderMode = "ok" | "denied" | "missing";
export type FakeRecStats = { getUserMedia: number; starts: number; stops: number; lastSize: number; lastSha: string | null; lastType: string | null };
export type TranscribeJob = { id: string; path: string; language: string | null; state: "queued" | "running" | "done" | "failed"; transcriptPath: string | null; createdAt: string; idempotencyKey: string | null };

/** Call BEFORE the first page.goto (it is an init script, so it survives reloads). */
export async function installFakeRecorder(page: Page, mode: RecorderMode = "ok") {
  await page.addInitScript((m: RecorderMode) => {
    const w = window as unknown as Record<string, unknown> & { __fakeRec: FakeRecStats };
    w.__fakeRec = { getUserMedia: 0, starts: 0, stops: 0, lastSize: 0, lastSha: null, lastType: null };
    if (m === "missing") {
      delete (w as Record<string, unknown>).MediaRecorder;
      return;
    }
    const md = navigator.mediaDevices ?? ((navigator as unknown as { mediaDevices: unknown }).mediaDevices = {});
    (md as { getUserMedia: unknown }).getUserMedia = async () => {
      w.__fakeRec.getUserMedia++;
      if (m === "denied") throw new DOMException("Permission denied", "NotAllowedError");
      return new MediaStream();
    };
    let n = 0;
    class FakeMediaRecorder extends EventTarget {
      state: "inactive" | "recording" | "paused" = "inactive";
      mimeType: string;
      stream: MediaStream;
      ondataavailable: ((e: Event) => void) | null = null;
      onstart: ((e: Event) => void) | null = null;
      onstop: ((e: Event) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      constructor(stream: MediaStream, opts?: { mimeType?: string }) {
        super();
        this.stream = stream;
        this.mimeType = opts?.mimeType || "audio/webm";
      }
      static isTypeSupported(t: string) { return /webm/.test(t); }
      private fire(name: string, ev: Event) {
        this.dispatchEvent(ev);
        const h = (this as unknown as Record<string, ((e: Event) => void) | null>)[`on${name}`];
        if (h) h.call(this, ev);
      }
      start() {
        if (this.state !== "inactive") throw new DOMException("already recording", "InvalidStateError");
        this.state = "recording";
        w.__fakeRec.starts++;
        this.fire("start", new Event("start"));
      }
      pause() { this.state = "paused"; }
      resume() { this.state = "recording"; }
      requestData() {}
      stop() {
        if (this.state === "inactive") throw new DOMException("not recording", "InvalidStateError");
        this.state = "inactive";
        n++;
        const bytes = new Uint8Array(2048);
        bytes.set([0x1a, 0x45, 0xdf, 0xa3]); // EBML magic, so it looks like webm
        bytes.set(new TextEncoder().encode(`fake-recording-${n}-${Math.random().toString(36).slice(2)}`), 8);
        const blob = new Blob([bytes], { type: "audio/webm" });
        w.__fakeRec.stops++;
        w.__fakeRec.lastSize = blob.size;
        w.__fakeRec.lastType = blob.type;
        void crypto.subtle.digest("SHA-256", bytes).then((d) => { w.__fakeRec.lastSha = [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join(""); });
        const de = new Event("dataavailable") as Event & { data: Blob };
        de.data = blob;
        this.fire("dataavailable", de);
        this.fire("stop", new Event("stop"));
      }
    }
    (w as Record<string, unknown>).MediaRecorder = FakeMediaRecorder;
  }, mode);
}

export const recStats = (page: Page) => page.evaluate(() => (window as unknown as { __fakeRec: FakeRecStats }).__fakeRec);
export const isRecording = async (page: Page) => Boolean(((await hoardState(page)).frag as { recording?: boolean }).recording);

/** Configure the fake's transcription for every following POST /transcribe (until reset). */
export const setTranscribe = (request: APIRequestContext, cfg: { text?: string; delayMs?: number; hold?: boolean }) => fakePost(request, "/__fake/transcribe", cfg);
/** Finish every held job now: writes the transcript file, then emits `transcript.done`. */
export const finishTranscribe = (request: APIRequestContext, cfg: { text?: string } = {}) => fakePost(request, "/__fake/transcribe/finish", cfg);
export async function transcribeJobs(request: APIRequestContext): Promise<TranscribeJob[]> {
  const res = await request.get("/__fake/transcribe");
  expect(res.status()).toBe(200);
  return (await res.json()).jobs;
}
export async function fakeUploadFull(request: APIRequestContext, id: string): Promise<{ id: string; name: string; mime: string; size: number; complete: boolean; sha256: string | null; path: string }> {
  const res = await request.get(`/__fake/uploads/${id}`);
  expect(res.status(), `fake upload ${id}`).toBe(200);
  return res.json();
}
/** Position in the fake's request log of the n-th request matching method and URL part, or -1. */
export async function logIndex(request: APIRequestContext, method: string, urlPart: string, nth = 0): Promise<number> {
  const log = await fakeLog(request);
  let seen = 0;
  for (let i = 0; i < log.length; i++) if (log[i].method === method && log[i].url.includes(urlPart) && seen++ === nth) return i;
  return -1;
}
export async function logCount(request: APIRequestContext, method: string, urlPart: string): Promise<number> {
  return (await fakeLog(request)).filter((e) => e.method === method && e.url.includes(urlPart)).length;
}
