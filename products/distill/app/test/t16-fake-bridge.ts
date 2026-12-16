// SPDX-License-Identifier: AGPL-3.0-only
// The T16 members of the browser tests' fake bridge (Lydia): `window.distill.audio = { version: 1 }` and `window.distill.transcribe` ({ status, start, job }), installed on top of
// the T4 multi-library bridge. The fake host's transcription is simulated inside the page: a job goes queued -> running -> done in `stepMs` each and, when done, the transcript
// is written through the fake store's `external` write (a watcher event, the change feed's part). Self-contained (serialised by `page.addInitScript`): the transcript text is a copy of
// test/fake-transcribe.ts. Contract: test/T16-CONTRACT.md "The fake host", "Platform and bridge". `t16(page)` is the test's handle.
import type { Page } from "@playwright/test";

export interface T16Options {
  /** false = no `audio` member (the older fakes). Default true. */
  audio?: boolean;
  host: boolean;
  model: string | null;
  /** ms each of queued and running last (default 400). */
  stepMs?: number;
}
export interface T16Call { api: "status" | "start" | "job"; args: unknown; t: number }

export function installT16(opts: T16Options): void {
  const w = window as unknown as { distill: Record<string, any>; __fake4: { external(l: string, p: string, t: string): void } }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
  let status = { host: opts.host, model: opts.model };
  const step = opts.stepMs ?? 400;
  const calls: T16Call[] = [];
  const jobs = new Map<string, { id: string; state: string; path: string; library: string; transcriptPath?: string }>();
  const doneAt: number[] = [];
  let failNext = false;
  const rec = (api: T16Call["api"], args: unknown) => calls.push({ api, args: copy(args ?? null), t: Date.now() });
  const transcript = (audioPath: string) =>
    `# Transcript of ${audioPath.split("/").pop()}\n\n[00:00] FAKE-TRANSCRIPT: the guide steps in at roller fourteen.\n[00:06] FAKE-TRANSCRIPT: speed is not the cause, jams happen at both speeds.\n[00:13] FAKE-TRANSCRIPT: add a two inch lead-in before the merge.\n`;
  if (opts.audio !== false) w.distill.audio = { version: 1 };
  w.distill.transcribe = {
    async status() {
      rec("status", null);
      return copy(status);
    },
    async start(req: { library: string; path: string }) {
      rec("start", req);
      if (!status.host) throw new Error("unavailable: no Netting host");
      if (!status.model) throw new Error("unavailable: the Netting host has no transcription model");
      const id = `job-${jobs.size + 1}`;
      const job = { id, state: "queued", path: req.path, library: req.library, transcriptPath: undefined as string | undefined };
      jobs.set(id, job);
      const fail = failNext;
      failNext = false;
      setTimeout(() => (job.state = "running"), step);
      setTimeout(() => {
        if (fail) {
          job.state = "failed";
          return;
        }
        job.transcriptPath = `${req.path}.transcript.md`;
        job.state = "done";
        doneAt.push(Date.now());
        w.__fake4.external(req.library, job.transcriptPath, transcript(req.path));
      }, 2 * step);
      return { jobId: id };
    },
    async job(id: string) {
      rec("job", id);
      const j = jobs.get(id);
      if (!j) throw new Error(`not-found: ${id}`);
      return { id: j.id, state: j.state, path: j.path, ...(j.transcriptPath ? { transcriptPath: j.transcriptPath } : {}) };
    },
  };
  // A microphone that is refused or missing (the real fake device is the default).
  const md = navigator.mediaDevices;
  const realGet = md.getUserMedia.bind(md);
  let deny: string | null = null;
  md.getUserMedia = ((c?: MediaStreamConstraints) => (deny ? Promise.reject(new DOMException("blocked for the test", deny)) : realGet(c))) as typeof md.getUserMedia;
  const api = {
    calls: () => copy(calls),
    clearCalls: () => void calls.splice(0),
    setStatus: (s: { host: boolean; model: string | null }) => void (status = copy(s)),
    denyMic: (name: string | null) => void (deny = name),
    failNextJob: () => void (failNext = true),
    doneAt: () => [...doneAt],
  };
  Object.defineProperty(window, "__t16", { value: Object.freeze(api), configurable: true });
}

type Api = { calls(): T16Call[]; clearCalls(): void; setStatus(s: { host: boolean; model: string | null }): void; denyMic(n: string | null): void; failNextJob(): void; doneAt(): number[] };
type Handle = { __t16: Api };
export function t16(page: Page) {
  return {
    calls: async (api?: T16Call["api"]) => (await page.evaluate(() => (window as unknown as Handle).__t16.calls())).filter((c) => !api || c.api === api),
    /** Everything but the status polls. */
    work: async () => (await page.evaluate(() => (window as unknown as Handle).__t16.calls())).filter((c) => c.api !== "status"),
    clearCalls: () => page.evaluate(() => (window as unknown as Handle).__t16.clearCalls()),
    setStatus: (s: { host: boolean; model: string | null }) => page.evaluate((x) => (window as unknown as Handle).__t16.setStatus(x), s),
    denyMic: (n: string | null) => page.evaluate((x) => (window as unknown as Handle).__t16.denyMic(x), n),
    failNextJob: () => page.evaluate(() => (window as unknown as Handle).__t16.failNextJob()),
    doneAt: () => page.evaluate(() => (window as unknown as Handle).__t16.doneAt()),
  };
}
