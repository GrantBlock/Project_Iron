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
import { App } from "./App";
import type { LibraryView, Platform } from "./platform/types";
import { applyEditorLook } from "./settings/apply";
import type { InitialSettings } from "./settings/controller";
import { applyTheme, loadPrefs, savePref } from "./shell/prefs";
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

export function start(platform: Platform, kind: "desktop" | "web"): void {
  // The theme goes on <html> before the first paint (the T1 prefs; then the settings file when the bridge has one).
  const prefs = loadPrefs();
  applyTheme(prefs.theme, prefs.aura);
  void Promise.all([loadSettings(platform), kind === "desktop" ? loadLibraries(platform) : Promise.resolve(null)]).then(([initial, libraries]) => {
    if (initial && initial !== "failed") {
      const t = initial.settings.theme;
      applyTheme(t.mode, t.aura);
      // localStorage stays a mirror of the file (T1's keys).
      savePref("theme", t.mode);
      savePref("aura", t.aura);
      applyEditorLook(initial.settings.editor);
    }
    ReactDOM.createRoot(document.getElementById("root")!).render(
      <React.StrictMode>
        <App platform={platform} kind={kind} initialSettings={initial} initialLibraries={libraries} />
      </React.StrictMode>,
    );
    installHook();
  });
}
