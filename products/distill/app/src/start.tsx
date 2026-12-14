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
import { App } from "./App";
import type { Platform } from "./platform/types";
import { applyTheme, loadPrefs } from "./shell/prefs";
import { installHook } from "./shell/refState";

export function start(platform: Platform, kind: "desktop" | "web"): void {
  // The theme goes on <html> before the first paint.
  const prefs = loadPrefs();
  applyTheme(prefs.theme, prefs.aura);
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App platform={platform} kind={kind} />
    </React.StrictMode>,
  );
  installHook();
}
