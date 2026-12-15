// SPDX-License-Identifier: AGPL-3.0-only
// T16: transcription through the Netting core (test/T16-CONTRACT.md "The main process"): `distill:transcribe:status | start | job`, sender-checked and
// zod-checked by ipc.ts's `handle`. Only a Shared library's audio, only with a host and a model; with no host nothing is sent, and the direct Claude
// connection never transcribes (A, SPEC). No reply, error or log holds the token.
import { z } from "zod";
import { isAudioEmbed, parseJob, parseTranscribeStatus } from "../audio/model";
import type { Library } from "./libraries";

type Handle = <A extends unknown[]>(channel: string, args: z.ZodType<A>, fn: (a: A) => Promise<unknown> | unknown) => void;

export class TranscribeError extends Error {
  constructor(
    public code: "unavailable" | "invalid" | "not-found" | "bad-path",
    message: string,
  ) {
    super(message);
    this.name = "TranscribeError";
  }
}

export interface TranscribeDeps {
  handle: Handle;
  libraries(): Promise<Library[]>;
  netting: { url: string; token: string; getToken?: () => Promise<string> } | null;
  pcName: string;
  fetch?: typeof fetch;
}

/** (A) T3's limits: a hung host never freezes the app. */
const STATUS_TIMEOUT_MS = 3000;
const REQUEST_TIMEOUT_MS = 10_000;
const NO_HOST = "no Netting host is set up or reachable, so there is no transcription (the direct Claude connection never transcribes)";
const NO_MODEL = "the Netting host has no transcription model installed";

const cleanRel = z
  .string()
  .min(1)
  .max(4096)
  .refine((p) => !p.startsWith("/") && !p.includes("\\") && !p.split("/").some((s) => s === ".." || s === "." || s === ""), "bad-path")
  // Review r1 should-fix 3: only an audio file is sent to the transcriber.
  .refine((p) => isAudioEmbed(p), "not-audio");
const startArg = z.object({ library: z.string().min(1).max(200), path: cleanRel }).strict();

export function registerTranscribe(deps: TranscribeDeps): void {
  const doFetch = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const headers = async (): Promise<Record<string, string>> => {
    const n = deps.netting!;
    const token = n.getToken ? await n.getToken() : n.token;
    return { Authorization: `Bearer ${token}`, "X-Distill-PC": deps.pcName };
  };
  const request = async (route: string, init: { method: "GET" | "POST"; body?: string }, ms: number): Promise<Response> => {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), ms);
    try {
      return await doFetch(`${deps.netting!.url}${route}`, {
        method: init.method,
        headers: { ...(await headers()), ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: init.body,
        signal: ac.signal,
        redirect: "manual",
      });
    } finally {
      clearTimeout(timer);
    }
  };
  /** { host, model }: no host configured = no request; a host that does not answer = host false. */
  const status = async (): Promise<{ host: boolean; model: string | null }> => {
    if (!deps.netting) return { host: false, model: null };
    let res: Response;
    try {
      res = await request("/transcribe/status", { method: "GET" }, STATUS_TIMEOUT_MS);
    } catch {
      return { host: false, model: null };
    }
    if (res.status === 401 || res.status === 403 || res.status >= 500 || res.type === "opaqueredirect") {
      await res.body?.cancel().catch(() => undefined);
      return { host: res.status === 401 || res.status === 403 ? false : res.status < 500, model: null };
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return { host: true, model: null };
    }
    const parsed = parseTranscribeStatus(await res.json().catch(() => null));
    return { host: true, model: parsed?.model ?? null };
  };
  const sharedLibrary = async (id: string): Promise<Library> => {
    const l = (await deps.libraries()).find((x) => x.id === id);
    if (!l) throw new TranscribeError("invalid", `no library ${id}`);
    if (l.scope !== "shared") throw new TranscribeError("invalid", "only a Shared library's audio is transcribed (a Local file never leaves this PC)");
    return l;
  };
  const rootOf = (l: Library) => l.root.split("/").filter(Boolean).join("/");
  const toRel = async (hostPath: string): Promise<string> => {
    for (const l of await deps.libraries()) {
      if (l.scope !== "shared") continue;
      const r = rootOf(l);
      if (hostPath.startsWith(r + "/")) return hostPath.slice(r.length + 1);
    }
    return hostPath;
  };

  deps.handle("distill:transcribe:status", z.tuple([]), () => status());

  deps.handle("distill:transcribe:start", z.tuple([z.unknown()]), async ([raw]) => {
    const r = startArg.safeParse(raw);
    if (!r.success) {
      const bad = r.error.issues.some((i) => i.message === "bad-path");
      throw new TranscribeError(bad ? "bad-path" : "invalid", bad ? "the audio path must be a clean library-relative path" : "bad arguments");
    }
    const l = await sharedLibrary(r.data.library);
    if (!deps.netting) throw new TranscribeError("unavailable", NO_HOST);
    const s = await status();
    if (!s.host) throw new TranscribeError("unavailable", NO_HOST);
    if (!s.model) throw new TranscribeError("unavailable", NO_MODEL);
    let res: Response;
    try {
      res = await request("/transcribe", { method: "POST", body: JSON.stringify({ path: `${rootOf(l)}/${r.data.path}` }) }, REQUEST_TIMEOUT_MS);
    } catch {
      throw new TranscribeError("unavailable", NO_HOST);
    }
    if (res.status === 409) throw new TranscribeError("unavailable", NO_MODEL);
    if (res.status === 404) throw new TranscribeError("not-found", r.data.path);
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new TranscribeError("unavailable", `the Netting host refused the transcription (it answered ${res.status})`);
    }
    const body = (await res.json().catch(() => null)) as { jobId?: unknown } | null;
    if (!body || typeof body.jobId !== "string" || !body.jobId) throw new TranscribeError("unavailable", "the Netting host gave no job");
    return { jobId: body.jobId };
  });

  deps.handle("distill:transcribe:job", z.tuple([z.string().min(1).max(200)]), async ([id]) => {
    if (!deps.netting) throw new TranscribeError("unavailable", NO_HOST);
    let res: Response;
    try {
      res = await request(`/jobs/${encodeURIComponent(id)}`, { method: "GET" }, REQUEST_TIMEOUT_MS);
    } catch {
      throw new TranscribeError("unavailable", NO_HOST);
    }
    if (res.status === 404) throw new TranscribeError("not-found", `job ${id}`);
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new TranscribeError("unavailable", `the Netting host answered ${res.status}`);
    }
    const j = parseJob(await res.json().catch(() => null));
    if (!j) throw new TranscribeError("unavailable", "the Netting host's job reply is not a job");
    return { id: j.id, state: j.state, path: await toRel(j.path), ...(j.transcriptPath ? { transcriptPath: await toRel(j.transcriptPath) } : {}) };
  });
}
