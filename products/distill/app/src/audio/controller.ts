// SPDX-License-Identifier: AGPL-3.0-only
// T16: the page's side of the audio recorder and its transcription (test/T16-CONTRACT.md "UI ids and behaviour"). Not React: the shell subscribes.
// Recording is the page's own MediaRecorder (A); the file is written through the store into the note's `.assets/`, then `![[name]]` goes in at the
// cursor. Transcription is offered only for a Shared note with a reachable host and a model (`canTranscribe`): the job is started at Stop, polled
// while it runs (A: every 150 ms so the chip shows each state) and, when it is done, the transcript becomes an AI notes entry (T10's write path).
import type { Platform } from "../platform/types";
import type { Tab, Workspace } from "../editor/workspace";
import type { AiController } from "../ai/controller";
import { assetsFolderOf } from "../editor/assets";
import { refreshAudioEmbeds } from "../editor/livePreview";
import { audioEmbed, audioFileName, canTranscribe, pickRecorderFormat, recorderError, transcriptPathOf, type JobState } from "./model";

export interface AudioState { available: boolean; recording: boolean; seconds: number; job: JobState | null; transcribe: boolean }
interface Job { id: string; state: JobState; library: string; note: string; audio: string; doneAt: number | null; handled: boolean }

/** (A) how often the host's transcription status is asked, and a running job polled. */
const STATUS_MS = 4000;
const JOB_POLL_MS = 150;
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
    const allow = f.getAttribute("allow");
    if (allow === null) return true;
    return allow.split(";").some((d) => d.trim().split(/\s+/)[0] === "microphone");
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
  private rec: { recorder: MediaRecorder; stream: MediaStream; chunks: Blob[]; ext: string; tab: Tab; mime: string } | null = null;
  /** Jobs by note key (`<library>\n<note path>`). */
  private jobs = new Map<string, Job>();
  private pollers = new Map<string, ReturnType<typeof setTimeout>>();
  private hideTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Blob URLs of the players, per tab (`<tab>\n<library>\n<path>`), revoked when the tab closes. */
  private urls = new Map<string, string>();
  private offWs: (() => void) | null = null;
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
    this.offWs = this.ws.subscribe(() => this.dropClosedTabs());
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
    this.release();
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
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
    const rec = { recorder, stream, chunks: [] as Blob[], ext: fmt.ext, tab, mime: fmt.mime };
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size) rec.chunks.push(e.data);
    };
    this.rec = rec;
    recorder.start(250);
    this.recording = true;
    this.seconds = 0;
    const t0 = Date.now();
    clearInterval(this.tickTimer);
    this.tickTimer = setInterval(() => {
      this.seconds = Math.floor((Date.now() - t0) / 1000);
      this.emit();
    }, 250);
    this.emit();
  }
  /** Stops the tracks: the microphone is released. */
  private release() {
    clearInterval(this.tickTimer);
    const r = this.rec;
    this.rec = null;
    this.recording = false;
    if (!r) return;
    try {
      if (r.recorder.state !== "inactive") r.recorder.stop();
    } catch {
      /* already stopped */
    }
    for (const t of r.stream.getTracks()) t.stop();
  }
  cancel() {
    this.release();
    this.emit();
    this.ws.focusEditor();
  }
  async stopAndSave(): Promise<void> {
    const r = this.rec;
    if (!r) return;
    const done = new Promise<void>((resolve) => {
      r.recorder.onstop = () => resolve();
    });
    this.release();
    this.emit();
    await done;
    const blob = new Blob(r.chunks, { type: r.mime });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const tab = r.tab;
    if (!bytes.length || !this.ws.tabs.includes(tab)) return;
    let saved: string | null = null;
    try {
      await this.ws.insertLater(tab.id, async (t) => {
        const [name] = await this.ws.saveAssets(t, [{ bytes, pick: (taken) => audioFileName(new Date(), r.ext, taken) }]);
        if (!name) return null;
        saved = name;
        return audioEmbed(name);
      });
    } catch (e) {
      this.error = `The recording was not saved: ${e instanceof Error ? e.message : String(e)}`;
      this.emit();
      return;
    }
    // The note is drawn rendered again (as after the pen, A), so the player shows although the cursor sits on the embed's line.
    if (saved && this.ws.active === tab) this.ws.inkChanged(true);
    if (saved && this.transcribeFor(tab)) void this.transcribe(tab, `${assetsFolderOf(tab.path!)}/${saved}`);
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
      this.jobs.set(k, { id: "", state: "failed", library: tab.library!, note: tab.path!, audio: audioPath, doneAt: null, handled: true });
      this.ws.showNotice("info", `Not transcribed: ${e instanceof Error ? e.message : String(e)}`);
      this.emit();
      return;
    }
    this.jobs.set(k, { id: jobId, state: "queued", library: tab.library!, note: tab.path!, audio: audioPath, doneAt: null, handled: false });
    this.emit();
    refreshAudioEmbeds();
    this.poll(k);
  }
  private poll(k: string) {
    clearTimeout(this.pollers.get(k));
    this.pollers.set(
      k,
      setTimeout(async () => {
        const j = this.jobs.get(k);
        if (!j || this.stopped) return;
        let info;
        try {
          info = await this.platform.transcribe.job(j.id);
        } catch {
          return this.poll(k);
        }
        if (this.jobs.get(k) !== j) return;
        if (info.state !== j.state) {
          j.state = info.state;
          this.emit();
        }
        if (info.state === "done") void this.finish(k, j, info.transcriptPath ?? transcriptPathOf(j.audio));
        else if (info.state === "failed") {
          this.emit();
          refreshAudioEmbeds();
        } else this.poll(k);
      }, JOB_POLL_MS),
    );
  }
  private async finish(k: string, j: Job, transcriptPath: string) {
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
    for (const path of this.candidates(tab, target)) {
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
      let offer = false;
      const j = this.job(tab);
      if (this.transcribeFor(tab) && !(j && (j.state === "queued" || j.state === "running") && j.audio === path) && !(j && j.state === "done" && j.audio === path)) {
        offer = await this.platform.store.read(tab.library, transcriptPathOf(path)).then(
          () => false,
          () => true,
        );
      }
      return { url, transcribe: offer ? () => void this.transcribe(tab, path) : null };
    }
    return null;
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
