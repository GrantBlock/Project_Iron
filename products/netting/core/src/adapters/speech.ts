// SPDX-License-Identifier: AGPL-3.0-only
// V1: speech adapter. Core is the only client of the speech service, which binds loopback only (VOICE.md, PLAN "Run 1b planner lines").
export interface SpeechStatus {
  stt: string | null;
  tts: string | null;
  vad: string | null;
  agent: boolean;
  gpu: { name: string; vramTotal: number } | null;
}

export interface SpeechAdapter {
  status(): Promise<SpeechStatus>;
}

export const SPEECH_DOWN: SpeechStatus = { stt: null, tts: null, vad: null, agent: false, gpu: null };

/** Default when no speech service is configured: everything null, agent false. */
export function noopSpeech(): SpeechAdapter {
  return { async status() { return { ...SPEECH_DOWN }; } };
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
  const url = u.origin + u.pathname.replace(/\/+$/, "") + "/status";
  return {
    async status() {
      const res = await fetch(url, { method: "GET", redirect: "error" });
      if (!res.ok) throw new Error(`speech service answered ${res.status}`);
      return (await res.json()) as SpeechStatus;
    },
  };
}
