// SPDX-License-Identifier: AGPL-3.0-only
// T14: the page's side of the settings (test/T14-CONTRACT.md): what is saved on this device, whether a Claude key is stored (never the
// key), the bad-file notice, and One Save through `platform.settings`. Without a `settings` member in the bridge (web build, the
// browser tests' older fake bridges) `available` is false and the defaults stand (with the theme from the T1 prefs).
import type { Platform } from "../platform/types";
import type { Prefs } from "../shell/prefs";
import { copySettings, defaultSettings, type Settings } from "./schema";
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

export class SettingsController {
  readonly available: boolean;
  saved: Settings;
  keySet: boolean;
  notice: string | null;
  version = 0;
  private listeners = new Set<() => void>();
  /** Called after an accepted Save with the settings the main process returned. */
  onSaved: ((s: Settings) => void) | null = null;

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
    } else {
      this.saved = copySettings(defaultSettings);
      if (initial === null) this.saved.theme = { mode: prefs.theme, aura: prefs.aura };
      this.keySet = false;
      this.notice = initial === "failed" ? "Settings could not be read, so the defaults are used for now." : null;
    }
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
    const r = await this.platform.settings.save(input);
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
