// SPDX-License-Identifier: AGPL-3.0-only
// V1: speech adapter. Core is the only client of the speech service, which binds loopback only (VOICE.md, PLAN "Run 1b planner lines").
export interface SpeechStatus {
  stt: string | null;
  tts: string | null;
  vad: string | null;
  agent: boolean;
  gpu: { name: string; vramTotal: number } | null;
}

/** V2: a speech-service transcription job as core sees it. */
export interface SpeechJobState {
  state: "queued" | "running" | "done" | "failed";
  transcript?: string;
  error?: string;
}

export interface SpeechAdapter {
  status(): Promise<SpeechStatus>;
  /** V2: hands audio to the speech service's queue. Rejects when the service is down or has no STT model. */
  submit?(a: { name: string; bytes: Buffer; language?: string }): Promise<{ id: string }>;
  /** V2: reads a speech job. Rejects when the job is unknown or the service is down. */
  job?(id: string): Promise<SpeechJobState>;
}

export const SPEECH_DOWN: SpeechStatus = { stt: null, tts: null, vad: null, agent: false, gpu: null };

/** Default when no speech service is configured: everything null, agent false. */
export function noopSpeech(): SpeechAdapter {
  return {
    async status() { return { ...SPEECH_DOWN }; },
    async submit() { throw new Error("no speech service configured"); },
    async job() { throw new Error("no speech service configured"); },
  };
}

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h === "[::1]" || h === "::1") return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  return !!m && Number(m[1]) === 127 && [m[2], m[3], m[4]].every((x) => Number(x) <= 255);
}

/** HTTP client for the speech service. Refuses any base URL that is not http(s) on loopback (no audio leaves the host). */
export function httpSpeech(baseUrl: string): SpeechAdapter {
  let u: URL;
  try { u = new URL(String(baseUrl)); } catch { throw new Error("speech base URL is not a valid absolute URL"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("speech base URL must be http(s)");
  if (u.username || u.password) throw new Error("speech base URL must not carry credentials");
  if (!isLoopbackHost(u.hostname)) throw new Error("speech service must be on loopback");
  const base = u.origin + u.pathname.replace(/\/+$/, "");
  const url = base + "/status";
  return {
    async status() {
      const res = await fetch(url, { method: "GET", redirect: "error" });
      if (!res.ok) throw new Error(`speech service answered ${res.status}`);
      return (await res.json()) as SpeechStatus;
    },
    async submit(a) {
      const q = new URLSearchParams({ name: a.name, ...(a.language ? { language: a.language } : {}) });
      const res = await fetch(`${base}/jobs?${q}`, {
        method: "POST", redirect: "error", headers: { "content-type": "application/octet-stream" }, body: new Uint8Array(a.bytes),
      });
      if (!res.ok) throw new Error(`speech service answered ${res.status}`);
      const b = (await res.json()) as { id?: unknown };
      if (typeof b.id !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(b.id)) throw new Error("speech service gave no job id");
      return { id: b.id };
    },
    async job(id) {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error("bad speech job id");
      const res = await fetch(`${base}/jobs/${id}`, { method: "GET", redirect: "error" });
      if (!res.ok) throw new Error(`speech service answered ${res.status}`);
      return (await res.json()) as SpeechJobState;
    },
  };
}
