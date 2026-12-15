// SPDX-License-Identifier: AGPL-3.0-only
// T16: the page's side of the audio recorder and its transcription (test/T16-CONTRACT.md "UI ids and behaviour"). Not React: the shell subscribes.
// Recording is the page's own MediaRecorder (A); the file is written through the store into the note's `.assets/`, then `![[name]]` goes in at the
// cursor. Transcription is offered only for a Shared note with a reachable host and a model (`canTranscribe`): the job is started at Stop, polled
// while it runs (review r1: `pollDelayMs`, 150 ms at first so the chip shows each state, then backing off) and, when it is done, the transcript becomes an AI notes entry (T10's write path).
import type { Platform } from "../platform/types";
import type { Tab, Workspace } from "../editor/workspace";
import type { AiController } from "../ai/controller";
import { assetsFolderOf } from "../editor/assets";
import { clearAudioEmbeds, refreshAudioEmbeds } from "../editor/livePreview";
import { layoutFor } from "../web/layout";
import { POLL_LIMIT_MS, allowGrantsMicrophone, audioEmbed, audioFileName, canTranscribe, limitMessage, pickRecorderFormat, pollDelayMs, recorderError, recordingLimit, transcriptPathOf, type JobState, type RecordingLimit } from "./model";

export interface AudioState { available: boolean; recording: boolean; seconds: number; job: JobState | null; transcribe: boolean }
interface Rec {
  recorder: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  bytes: number;
  ext: string;
  mime: string;
  tab: Tab;
  library: string;
  note: string;
  startedAt: number;
  stopped: Promise<void>;
  finishing?: Promise<void>;
}
export interface Pending { bytes: Uint8Array; ext: string; mime: string; tab: Tab; library: string; note: string; name: string | null; failures: number; url: string | null; message?: string | null }
interface Job { id: string; state: JobState; library: string; note: string; audio: string; doneAt: number | null; handled: boolean; startedAt: number; errors: number }

/** (A) how often the host's transcription status is asked, and a running job polled. */
const STATUS_MS = 4000;
/** (A) the chip stays this long after done. */
const DONE_SHOWN_MS = 3000;

const dec = new TextDecoder();
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "");

/**
 * T16 (A, ISSUES 96): in a same-origin frame, record only when the frame grants the microphone by name (`allow="microphone"`). Browsers let a
 * same-origin frame with `allow=""` use the microphone anyway (the feature's default allowlist is 'self'), but Hoard's empty `allow` says it does not
 * offer it, so Distill keeps to that. A cross-origin frame (no frameElement) is left to the browser.
 */
function frameGrantsMicrophone(): boolean {
  try {
    if (window.parent === window) return true;
    const f = window.frameElement;
    if (!f) return true;
    return allowGrantsMicrophone(f.getAttribute("allow"));
  } catch {
    return true;
  }
}

export class AudioController {
  available = false;
  status: { host: boolean; model: string | null } = { host: false, model: null };
  recording = false;
  seconds = 0;
  error: string | null = null;
  private listeners = new Set<() => void>();
  private version = 0;
  private statusTimer: ReturnType<typeof setInterval> | undefined;
  private tickTimer: ReturnType<typeof setInterval> | undefined;
  private rec: Rec | null = null;
  /** Review r1 must-fix 2a: a recording that could not be saved, kept for Retry and Download. */
  /** Review r2: every kept recording, oldest first; one goes only when it is saved or discarded. */
  kept: Pending[] = [];
  /** Jobs by note key (`<library>\n<note path>`). */
  private jobs = new Map<string, Job>();
  private pollers = new Map<string, ReturnType<typeof setTimeout>>();
  private hideTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Blob URLs of the players, per tab (`<tab>\n<library>\n<path>`), revoked when the tab closes. */
  private urls = new Map<string, string>();
  private offWs: (() => void) | null = null;
  private offPage: (() => void) | null = null;
  private stopped = false;

  constructor(
    private platform: Platform,
    private ws: Workspace,
    private ai: AiController,
  ) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  async start(): Promise<void> {
    this.stopped = false;
    this.offWs?.();
    this.offWs = this.ws.subscribe(() => {
      this.dropClosedTabs();
      // Review r1 must-fix 1a: the recording's tab closed (the last one too): the microphone goes off, what was recorded is kept.
      const r = this.rec;
      if (r && !this.ws.tabs.includes(r.tab)) void this.finish(r, null);
    });
    this.offPage?.();
    // Review r1 must-fix 1b: a page that goes away or is hidden ends the recording and keeps it.
    // Review r2: a hidden page ends the recording only on a touch layout (a phone or tablet suspends it); a desktop window that is merely covered
    // records on. pagehide ends it on every layout.
    const onHidden = () => {
      if (document.visibilityState === "hidden" && layoutFor(window.innerWidth) !== "desktop") void this.finishAll();
    };
    const onPagehide = () => {
      this.leaving = true;
      void this.finishAll();
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onPagehide);
    this.offPage = () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onPagehide);
    };
    try {
      this.available = (await this.platform.audio.status()).available;
    } catch {
      this.available = false;
    }
    this.emit();
    if (!this.available) return;
    await this.askStatus();
    clearInterval(this.statusTimer);
    this.statusTimer = setInterval(() => void this.askStatus(), STATUS_MS);
  }
  stop() {
    this.stopped = true;
    clearInterval(this.statusTimer);
    clearInterval(this.tickTimer);
    for (const t of this.pollers.values()) clearTimeout(t);
    for (const t of this.hideTimers.values()) clearTimeout(t);
    this.pollers.clear();
    this.hideTimers.clear();
    this.offWs?.();
    this.offWs = null;
    this.offPage?.();
    this.offPage = null;
    // The app goes (the web build's unmount saved it through the flush already): a recording still running is ended and kept as far as possible.
    this.leaving = true;
    void this.finishAll();
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
    // Review r1 should-fix 5.
    clearAudioEmbeds();
  }
  private async askStatus() {
    const s = await this.platform.transcribe.status().catch(() => ({ host: false, model: null }));
    if (s.host !== this.status.host || s.model !== this.status.model) {
      this.status = s;
      this.emit();
      refreshAudioEmbeds();
    }
  }

  // ---- what the page shows ------------------------------------------------------------------------------------------------------------
  private keyOf(tab: Tab | null | undefined): string | null {
    return tab?.library && tab.path ? `${tab.library}\n${tab.path}` : null;
  }
  private scopeOf(library: string | null): "shared" | "local" {
    return this.ws.libraries.find((l) => l.id === library)?.scope === "shared" ? "shared" : "local";
  }
  transcribeFor(tab: Tab | null | undefined = this.ws.active): boolean {
    if (!tab?.library || !tab.path) return false;
    return canTranscribe({ host: this.status.host, model: this.status.model, scope: this.scopeOf(tab.library) });
  }
  job(tab: Tab | null | undefined = this.ws.active): Job | null {
    const k = this.keyOf(tab);
    return k ? (this.jobs.get(k) ?? null) : null;
  }
  state(): AudioState {
    return { available: this.available, recording: this.recording, seconds: this.seconds, job: this.job()?.state ?? null, transcribe: this.transcribeFor() };
  }
  /** Why the mic button is disabled for this tab, or null. */
  reason(tab: Tab): string | null {
    if (!this.available) return "Record audio: recording is not available in this window (no audio support)";
    if (!tab.path || !tab.library) return "Record audio: save the note first, it has no file yet";
    return null;
  }

  // ---- recording ------------------------------------------------------------------------------------------------------------------------
  async record(tab: Tab): Promise<void> {
    if (this.reason(tab) || this.recording || this.rec) return;
    this.error = null;
    this.emit();
    const fmt = typeof MediaRecorder === "undefined" ? null : pickRecorderFormat((m) => MediaRecorder.isTypeSupported(m));
    if (!fmt || !navigator.mediaDevices?.getUserMedia) {
      this.error = recorderError(null);
      this.emit();
      return;
    }
    if (!frameGrantsMicrophone()) {
      this.error = recorderError({ name: "NotAllowedError" });
      this.emit();
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      this.error = recorderError(e as { name?: string });
      this.emit();
      return;
    }
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: fmt.mime });
    } catch {
      for (const t of stream.getTracks()) t.stop();
      this.error = recorderError(null);
      this.emit();
      return;
    }
    const rec: Rec = { recorder, stream, chunks: [], bytes: 0, ext: fmt.ext, tab, library: tab.library!, note: tab.path!, mime: fmt.mime, startedAt: Date.now(), stopped: new Promise<void>((r) => recorder.addEventListener("stop", () => r(), { once: true })) };
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size) {
        rec.chunks.push(e.data);
        rec.bytes += e.data.size;
      }
    };
    // Review r1 must-fix 1: the device going away, an error or the recorder stopping by itself ends the recording, and what was recorded is kept.
    recorder.addEventListener("error", () => void this.finish(rec, null));
    recorder.addEventListener("stop", () => {
      if (this.rec === rec) void this.finish(rec, null);
    });
    for (const t of stream.getTracks()) t.addEventListener("ended", () => void this.finish(rec, null));
    this.rec = rec;
    recorder.start(250);
    this.recording = true;
    this.seconds = 0;
    clearInterval(this.tickTimer);
    this.tickTimer = setInterval(() => {
      const ms = Date.now() - rec.startedAt;
      this.seconds = Math.floor(ms / 1000);
      // Review r1 must-fix 2c: a [cap] stops the recording by itself; it is saved and the page says why.
      const limit = recordingLimit(ms, rec.bytes);
      if (limit) void this.finish(rec, limit);
      else this.emit();
    }, 250);
    this.emit();
  }
  /** Stops the recorder and the tracks (the microphone is released) and gives the recorded bytes. Once per recording. */
  private async end(rec: Rec): Promise<Uint8Array> {
    if (this.rec === rec) this.rec = null;
    clearInterval(this.tickTimer);
    this.recording = false;
    try {
      if (rec.recorder.state !== "inactive") rec.recorder.stop();
    } catch {
      /* already stopped */
    }
    for (const t of rec.stream.getTracks()) t.stop();
    this.emit();
    // The last chunk comes with the stop event; a recorder that never says so is not waited for long.
    await Promise.race([rec.stopped, new Promise((r) => setTimeout(r, 1500))]);
    const blob = new Blob(rec.chunks, { type: rec.mime });
    return new Uint8Array(await blob.arrayBuffer());
  }
  /** Ends a recording and keeps it: saved to the note's `.assets/`, embedded when its tab is still open. */
  private async finish(rec: Rec, limit: RecordingLimit | null): Promise<void> {
    if (rec.finishing) return rec.finishing;
    rec.finishing = (async () => {
      const bytes = await this.end(rec);
      if (!bytes.length) {
        if (limit === null && this.ws.tabs.includes(rec.tab)) this.error = recorderError(null);
        this.emit();
        return;
      }
      const p: Pending = { bytes, ext: rec.ext, mime: rec.mime, tab: rec.tab, library: rec.library, note: rec.note, name: null, failures: 0, url: null };
      await this.save(p, limit);
    })();
    return rec.finishing;
  }
  /** The app's flush: on a desktop-width page that is only hidden the recording goes on (review r2); otherwise it is ended and saved. */
  async flushRecording(): Promise<void> {
    if (document.visibilityState === "hidden" && layoutFor(window.innerWidth) === "desktop" && !this.leaving) return;
    await this.finishAll();
  }
  /** Set by pagehide and by stop(): the page or the app is going. */
  private leaving = false;
  /** Every running recording is ended and saved (a page that goes away, the web build's unmount, a window that closes). */
  async finishAll(): Promise<void> {
    const r = this.rec;
    if (r) await this.finish(r, null);
  }
  cancel() {
    const r = this.rec;
    if (!r) return;
    r.finishing = this.end(r).then(() => undefined);
    this.ws.focusEditor();
  }
  async stopAndSave(): Promise<void> {
    const r = this.rec;
    if (r) await this.finish(r, null);
  }
  /** Writes a kept recording; on failure keeps the bytes with Retry, and after a second failure offers them as a download (must-fix 2a). */
  private async save(p: Pending, limit: RecordingLimit | null): Promise<void> {
    const open = this.ws.tabs.includes(p.tab) && p.tab.library === p.library && p.tab.path === p.note;
    const folder = assetsFolderOf(p.note);
    let saved: string | null = null;
    try {
      if (open) {
        await this.ws.insertLater(p.tab.id, async () => {
          saved = await this.createFile(p, folder);
          return audioEmbed(saved);
        });
      } else saved = await this.createFile(p, folder);
    } catch (e) {
      p.failures++;
      if (!p.name) p.name = audioFileName(new Date(), p.ext, []);
      if (p.failures >= 2 && !p.url) p.url = URL.createObjectURL(new Blob([p.bytes.slice().buffer as ArrayBuffer], { type: p.mime }));
      if (!this.kept.includes(p)) this.kept.push(p);
      p.message = `The recording could not be saved (${e instanceof Error ? e.message : String(e)}); it is kept here: Retry${p.url ? ", download it" : ""} or discard it.`;
      this.emit();
      return;
    }
    this.drop(p);
    this.error = limit ? limitMessage(limit) : this.error;
    this.emit();
    if (!saved) return;
    // The note is drawn rendered again (as after the pen, A), so the player shows although the cursor sits on the embed's line.
    if (open && this.ws.active === p.tab) this.ws.inkChanged(true);
    if (open && this.transcribeFor(p.tab)) void this.transcribe(p.tab, `${folder}/${saved}`);
  }
  private async createFile(p: Pending, folder: string): Promise<string> {
    const listed = await this.platform.store.list(p.library, folder).then((l) => l.map((x) => x.name), () => [] as string[]);
    const name = audioFileName(new Date(), p.ext, listed);
    await this.platform.store.create(p.library, `${folder}/${name}`, p.bytes);
    return name;
  }
  /** Retry of a kept recording (review r2: each one on its own). */
  async retry(p: Pending): Promise<void> {
    if (!this.kept.includes(p)) return;
    p.message = null;
    this.emit();
    await this.save(p, null);
  }
  /** The user throws a kept recording away (review r2, A): nothing is written. */
  discard(p: Pending) {
    this.drop(p);
    this.emit();
  }
  private drop(p: Pending) {
    const i = this.kept.indexOf(p);
    if (i >= 0) this.kept.splice(i, 1);
    if (p.url) URL.revokeObjectURL(p.url);
    p.url = null;
  }

  // ---- transcription -------------------------------------------------------------------------------------------------------------------
  /** Starts a job for an audio file of the tab's note (library-relative path). */
  async transcribe(tab: Tab, audioPath: string): Promise<void> {
    const k = this.keyOf(tab);
    if (!k || !this.transcribeFor(tab)) return;
    const running = this.jobs.get(k);
    if (running && (running.state === "queued" || running.state === "running")) return;
    clearTimeout(this.hideTimers.get(k));
    let jobId: string;
    try {
      jobId = (await this.platform.transcribe.start({ library: tab.library!, path: audioPath })).jobId;
    } catch (e) {
      this.jobs.set(k, { id: "", state: "failed", library: tab.library!, note: tab.path!, audio: audioPath, doneAt: null, handled: true, startedAt: Date.now(), errors: 0 });
      this.ws.showNotice("info", `Not transcribed: ${e instanceof Error ? e.message : String(e)}`);
      this.emit();
      return;
    }
    this.jobs.set(k, { id: jobId, state: "queued", library: tab.library!, note: tab.path!, audio: audioPath, doneAt: null, handled: false, startedAt: Date.now(), errors: 0 });
    this.emit();
    refreshAudioEmbeds();
    this.poll(k);
  }
  /** The note of a job is open in a tab. */
  private open(k: string): boolean {
    return this.ws.tabs.some((t) => this.keyOf(t) === k);
  }
  private poll(k: string) {
    clearTimeout(this.pollers.get(k));
    const j = this.jobs.get(k);
    if (!j || this.stopped) return;
    const elapsed = Date.now() - j.startedAt;
    this.pollers.set(
      k,
      setTimeout(async () => {
        const j2 = this.jobs.get(k);
        if (!j2 || j2 !== j || this.stopped) return;
        // Review r1 should-fix 1: a note that is not open any more is not followed, and nor is a job past the limit.
        if (!this.open(k)) {
          this.jobs.delete(k);
          this.pollers.delete(k);
          this.emit();
          return;
        }
        if (Date.now() - j.startedAt > POLL_LIMIT_MS) {
          j.state = "failed";
          this.emit();
          refreshAudioEmbeds();
          return;
        }
        let info;
        try {
          info = await this.platform.transcribe.job(j.id);
          j.errors = 0;
        } catch {
          j.errors++;
          return this.poll(k);
        }
        if (this.jobs.get(k) !== j) return;
        if (info.state !== j.state) {
          j.state = info.state;
          this.emit();
        }
        if (info.state === "done") void this.finishJob(k, j, info.transcriptPath ?? transcriptPathOf(j.audio));
        else if (info.state === "failed") {
          this.emit();
          refreshAudioEmbeds();
        } else this.poll(k);
      }, pollDelayMs(elapsed, j.errors)),
    );
  }
  private async finishJob(k: string, j: Job, transcriptPath: string) {
    if (j.handled) return;
    j.handled = true;
    j.doneAt = Date.now();
    const text = await this.platform.store.read(j.library, transcriptPath).then(
      (r) => dec.decode(r.bytes),
      () => "",
    );
    // The entry's text is the transcript's lines (its own heading dropped, A).
    const body = text.replace(/\r\n?/g, "\n").replace(/^# .*\n+/, "").trim();
    if (body) await this.ai.addTranscript(j.library, j.note, body);
    refreshAudioEmbeds();
    this.emit();
    this.hideTimers.set(
      k,
      setTimeout(() => {
        if (this.jobs.get(k) === j) this.jobs.delete(k);
        this.emit();
      }, DONE_SHOWN_MS),
    );
  }
  dismiss(tab: Tab | null | undefined = this.ws.active) {
    const k = this.keyOf(tab);
    if (k && this.jobs.get(k)?.state === "failed") {
      this.jobs.delete(k);
      this.emit();
    }
  }

  // ---- the inline player ----------------------------------------------------------------------------------------------------------------
  private candidates(tab: Tab, target: string): string[] {
    const out = [tab.path ? `${assetsFolderOf(tab.path)}/${target}` : null, tab.path ? `${dirOf(tab.path)}${target}` : target, target].filter((x): x is string => !!x);
    return [...new Set(out)];
  }
  /** A player's source and whether its Transcribe button is offered; null when the file is not there. */
  async player(tab: Tab, target: string): Promise<{ url: string; transcribe: (() => void) | null } | null> {
    if (!tab.library) return null;
    // Review r1 should-fix 2: a player drawn again uses the URL it has; the file is read once per tab.
    const cands = this.candidates(tab, target);
    const hit = cands.find((path) => this.urls.has(`${tab.id}\n${tab.library}\n${path}`));
    for (const path of hit ? [hit] : cands) {
      const cached = this.urls.get(`${tab.id}\n${tab.library}\n${path}`);
      if (cached) return { url: cached, transcribe: await this.offerFor(tab, path) };
      let bytes: Uint8Array;
      try {
        bytes = (await this.platform.store.read(tab.library, path)).bytes;
      } catch {
        continue;
      }
      const key = `${tab.id}\n${tab.library}\n${path}`;
      let url = this.urls.get(key);
      if (!url) {
        const type = /\.webm$/i.test(path) ? "audio/webm" : /\.ogg$/i.test(path) ? "audio/ogg" : /\.(m4a|aac)$/i.test(path) ? "audio/mp4" : /\.mp3$/i.test(path) ? "audio/mpeg" : /\.wav$/i.test(path) ? "audio/wav" : "application/octet-stream";
        url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type }));
        if (!this.ws.tabs.includes(tab)) {
          URL.revokeObjectURL(url);
          return null;
        }
        this.urls.set(key, url);
      }
      return { url, transcribe: await this.offerFor(tab, path) };
    }
    return null;
  }
  /** The Transcribe action of an audio file, when it is offered: canTranscribe, no job running or done for it, no transcript yet. */
  private async offerFor(tab: Tab, path: string): Promise<(() => void) | null> {
    if (!tab.library || !this.transcribeFor(tab)) return null;
    const j = this.job(tab);
    if (j && j.audio === path && (j.state === "queued" || j.state === "running" || j.state === "done")) return null;
    const missing = await this.platform.store.read(tab.library, transcriptPathOf(path)).then(
      () => false,
      () => true,
    );
    return missing ? () => void this.transcribe(tab, path) : null;
  }
  private dropClosedTabs() {
    const open = new Set(this.ws.tabs.map((t) => t.id));
    for (const [k, url] of [...this.urls]) {
      if (!open.has(k.slice(0, k.indexOf("\n")))) {
        URL.revokeObjectURL(url);
        this.urls.delete(k);
      }
    }
  }
}
