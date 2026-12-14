// SPDX-License-Identifier: AGPL-3.0-only
// B06: keeps view, lanes, scope and filters across restarts. Browser build: localStorage (every access in try/catch;
// private windows or blocked storage just mean no saving). Electron: window.burst.settings() / saveSettings(), which
// the main process validates and writes to <userData>/settings.json (src/native/settings.ts). Loaded before the store
// is created (main.tsx); saved on every change of one of those fields.
import { parseSettings, type Settings } from "../native/settings";
import type { ShellState, Store } from "./store";

export const STORAGE_KEY = "burst.settings";

export interface SettingsBackend {
  load(): Promise<Settings | null>;
  save(s: Settings): void;
}

type Bridge = { settings?: () => Promise<unknown>; saveSettings?: (s: Settings) => Promise<unknown> };

export function localStorageBackend(storage: () => Storage | null = () => window.localStorage): SettingsBackend {
  return {
    async load() {
      try {
        const raw = storage()?.getItem(STORAGE_KEY);
        return raw ? parseSettings(JSON.parse(raw)) : null;
      } catch {
        return null;
      }
    },
    save(s) {
      try {
        storage()?.setItem(STORAGE_KEY, JSON.stringify(s));
      } catch {
        /* storage blocked or full: not saved */
      }
    },
  };
}

export function bridgeBackend(bridge: Required<Bridge>): SettingsBackend {
  return {
    async load() {
      try {
        return parseSettings(await bridge.settings());
      } catch {
        return null;
      }
    },
    save(s) {
      void bridge.saveSettings(s).catch(() => undefined);
    },
  };
}

/** Electron (window.burst has settings) or the browser. */
export function pageBackend(): SettingsBackend {
  const b = (window as unknown as { burst?: Bridge }).burst;
  return b?.settings && b.saveSettings ? bridgeBackend(b as Required<Bridge>) : localStorageBackend();
}

export const settingsOf = (s: ShellState): Settings => ({ version: 1, view: s.view, lanes: s.lanes, scope: s.scope, filters: s.filters });

/** The state with saved settings applied. */
export const withSettings = (s: ShellState, saved: Settings | null): ShellState =>
  saved ? { ...s, view: saved.view, lanes: saved.lanes, scope: saved.scope, filters: saved.filters } : s;

/** Save whenever view, lanes, scope or filters change. Returns the unsubscribe. */
export function startPersist(store: Store, backend: SettingsBackend): () => void {
  let last = JSON.stringify(settingsOf(store.get()));
  return store.subscribe(() => {
    const now = settingsOf(store.get());
    const text = JSON.stringify(now);
    if (text === last) return;
    last = text;
    backend.save(now);
  });
}
