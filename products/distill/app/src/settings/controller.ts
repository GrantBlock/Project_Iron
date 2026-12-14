// SPDX-License-Identifier: AGPL-3.0-only
// T14: the page's side of the settings (test/T14-CONTRACT.md): what is saved on this device, whether a Claude key is stored (never the
// key), the bad-file notice, and One Save through `platform.settings`. Without a `settings` member in the bridge (web build, the
// browser tests' older fake bridges) `available` is false and the defaults stand (with the theme from the T1 prefs).
import type { Platform } from "../platform/types";
import type { Prefs } from "../shell/prefs";
import { READ_ONLY_SAVE, copySettings, defaultSettings, isReadOnlyNotice, type Settings } from "./schema";
import type { SaveInput, SaveResult, SettingsLoad } from "./store";

/** `state().settings` (contract): the saved settings without `version`, `paired` always false, `keySet` only whether a key is stored. */
export interface SettingsState {
  defaultScope: Settings["defaultScope"];
  netting: { host: string; paired: false };
  claudeConnection: { enabled: boolean; keySet: boolean };
  editor: Settings["editor"];
  pen: Settings["pen"];
  theme: Settings["theme"];
}

/** What start.tsx got from the bridge before the first paint: null = no settings member; "failed" = the load was refused. */
export type InitialSettings = SettingsLoad | null | "failed";

/** Review r1 must-fix 1 (A): the waits before the next automatic load while read-only: 3 s, 6 s, 12 s, then every 15 s. */
export const RETRY_STEPS_MS = [3000, 6000, 12000, 15000];
/** How long one retry waits for its answer (as start.tsx's first wait) before it counts as failed. */
export const LOAD_WAIT_MS = 4000;
const FAILED_NOTICE = "Settings could not be read, so the defaults are used for now.";

export class SettingsController {
  readonly available: boolean;
  saved: Settings;
  keySet: boolean;
  notice: string | null;
  /**
   * Review r1 must-fix 1: the real file has not been read (the first load failed, was not answered in time, or the store said it could
   * not read the file). While true a Save sends nothing and the Appearance theme is for this session only; loads are asked again.
   */
  readOnly = false;
  /** Bumped by every load that lifted the read-only state, so the Settings view takes the real values. */
  loadSeq = 0;
  version = 0;
  private listeners = new Set<() => void>();
  /** Called after an accepted Save with the settings the main process returned. */
  onSaved: ((s: Settings) => void) | null = null;
  /** Called when a later load read the real file (read-only lifted) with its settings. */
  onLoaded: ((s: Settings) => void) | null = null;
  private retries = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Each load gets a number; an answer older than the last one taken is dropped (the last answer wins). */
  private asked = 0;
  private taken = 0;
  private stopped = false;

  constructor(
    private platform: Platform,
    initial: InitialSettings,
    prefs: Prefs,
  ) {
    this.available = initial !== null;
    if (initial && initial !== "failed") {
      this.saved = copySettings(initial.settings);
      this.keySet = initial.claudeKeySet;
      this.notice = initial.notice;
      this.readOnly = isReadOnlyNotice(initial.notice);
    } else {
      this.saved = copySettings(defaultSettings);
      if (initial === null) this.saved.theme = { mode: prefs.theme, aura: prefs.aura };
      this.keySet = false;
      this.notice = initial === "failed" ? FAILED_NOTICE : null;
      this.readOnly = initial === "failed";
    }
  }

  /** The next automatic load, with backoff (never a tight loop). */
  private schedule() {
    clearTimeout(this.timer);
    if (this.stopped || !this.readOnly) return;
    const wait = RETRY_STEPS_MS[Math.min(this.retries, RETRY_STEPS_MS.length - 1)];
    this.retries++;
    this.timer = setTimeout(() => void this.reload(), wait);
  }

  /** Ask for the settings again (the automatic retry, or `settings-retry`). */
  async reload(): Promise<void> {
    if (!this.available || this.stopped) return;
    clearTimeout(this.timer);
    const n = ++this.asked;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let r: SettingsLoad | null | "failed";
    try {
      const timeout = new Promise<"failed">((resolve) => (timer = setTimeout(() => resolve("failed"), LOAD_WAIT_MS)));
      r = await Promise.race([this.platform.settings.load(), timeout]);
    } catch {
      r = "failed";
    } finally {
      clearTimeout(timer);
    }
    if (this.stopped || n < this.taken) return;
    if (r && r !== "failed" && !isReadOnlyNotice(r.notice)) {
      this.taken = n;
      this.saved = copySettings(r.settings);
      this.keySet = r.claudeKeySet;
      this.notice = r.notice;
      if (this.readOnly) {
        this.readOnly = false;
        this.retries = 0;
        this.loadSeq++;
        this.onLoaded?.(copySettings(r.settings));
      }
      this.emit();
      return;
    }
    // Still not read: a newer load may already be under way; only the newest one schedules the next.
    if (n === this.asked) {
      this.readOnly = true;
      this.schedule();
      this.emit();
    }
  }

  /** The shell is mounted: the automatic retries may run (started from an effect, so a discarded controller never asks). */
  start() {
    this.stopped = false;
    if (this.readOnly) this.schedule();
  }

  /** The shell goes away: no more timers. */
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  /** One Save: one `platform.settings.save` call; on an accepted one the page takes the returned settings. */
  async save(input: SaveInput): Promise<SaveResult> {
    // Read-only: nothing is sent, so nothing can reach the real file.
    if (this.readOnly) return { ok: false, errors: [{ field: "settings", message: READ_ONLY_SAVE }] };
    const r = await this.platform.settings.save(input);
    if (!r.ok && r.errors.some((e) => e.field === "settings" && e.message === READ_ONLY_SAVE)) {
      // The store found it could not read the file (it answered a load the page did not see as read-only): read-only from here.
      this.readOnly = true;
      this.schedule();
      this.emit();
    }
    if (r.ok) {
      this.saved = copySettings(r.settings);
      this.keySet = r.claudeKeySet;
      this.onSaved?.(copySettings(r.settings));
      this.emit();
    }
    return r;
  }

  dismissNotice() {
    this.notice = null;
    this.emit();
  }

  state(): SettingsState {
    const s = this.saved;
    return {
      defaultScope: s.defaultScope,
      netting: { host: s.netting.host, paired: false },
      claudeConnection: { enabled: s.claudeConnection.enabled, keySet: this.keySet },
      editor: { ...s.editor },
      pen: { ...s.pen },
      theme: { ...s.theme },
    };
  }
}
