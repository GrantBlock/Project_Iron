// SPDX-License-Identifier: AGPL-3.0-only
// Mounts the shell with one platform implementation; shared by the desktop entry (main.tsx) and the web entry
// (web/main.tsx).
import React from "react";
import ReactDOM from "react-dom/client";
// The design tokens, read only through the "@design-system" alias of vite.config.ts.
import "@design-system/styles.css";
import "./shell/aura.css";
import "./shell/shell.css";
import "./editor/editor.css";
import "./sync/sync.css";
import "./settings/settings.css";
import { App, type WebSession } from "./App";
import type { LibraryView, Platform } from "./platform/types";
import { applyEditorLook } from "./settings/apply";
import type { InitialSettings } from "./settings/controller";
import { applyTheme, loadPrefs, savePref, type Prefs } from "./shell/prefs";
import { installHook } from "./shell/refState";

/** T14 (A): how long the start waits for the settings before it draws with the defaults. */
const SETTINGS_WAIT_MS = 4000;

/** T14: the settings file is read before the first paint of the look is settled (contract "Theme"). */
async function loadSettings(platform: Platform): Promise<InitialSettings> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<"failed">((resolve) => (timer = setTimeout(() => resolve("failed"), SETTINGS_WAIT_MS)));
    return await Promise.race([platform.settings.load(), timeout]);
  } catch {
    return "failed";
  } finally {
    clearTimeout(timer);
  }
}

/** T14: the libraries are asked for together with the settings, so the first state() already lists them (null = not known yet). */
async function loadLibraries(platform: Platform): Promise<LibraryView[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), SETTINGS_WAIT_MS)));
    return await Promise.race([platform.libraries(), timeout]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** T13: what the web entry and mountDistill add: the session, the look the host page asked for, where to draw. */
export interface StartOptions {
  web?: WebSession;
  prefs?: Prefs;
  /** Where the app is drawn (default `#root`). */
  element?: HTMLElement;
}

let hooked = false;

/** Mounts the app; the returned function removes it (T13: mountDistill's unmount, the web entry's switch to a session). */
export function start(platform: Platform, kind: "desktop" | "web", opts: StartOptions = {}): () => void {
  // The theme goes on <html> before the first paint (the T1 prefs; then the settings file when the bridge has one).
  const prefs = opts.prefs ?? loadPrefs();
  applyTheme(prefs.theme, prefs.aura);
  let root: ReactDOM.Root | null = null;
  let gone = false;
  void Promise.all([loadSettings(platform), kind === "desktop" || opts.web?.token ? loadLibraries(platform) : Promise.resolve(null)]).then(([initial, libraries]) => {
    if (gone) return;
    if (initial && initial !== "failed" && !opts.prefs) {
      const t = initial.settings.theme;
      applyTheme(t.mode, t.aura);
      // localStorage stays a mirror of the file (T1's keys).
      savePref("theme", t.mode);
      savePref("aura", t.aura);
      applyEditorLook(initial.settings.editor);
    }
    root = ReactDOM.createRoot(opts.element ?? document.getElementById("root")!);
    root.render(
      <React.StrictMode>
        <App platform={platform} kind={kind} initialSettings={initial} initialLibraries={libraries} web={opts.web} initialPrefs={opts.prefs} />
      </React.StrictMode>,
    );
    if (!hooked) {
      hooked = true;
      try {
        installHook();
      } catch {
        /* a second Distill on the page: the first hook stays */
      }
    }
  });
  return () => {
    gone = true;
    root?.unmount();
    root = null;
  };
}
