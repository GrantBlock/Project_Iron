// SPDX-License-Identifier: AGPL-3.0-only
import React from "react";
import ReactDOM from "react-dom/client";
// The design tokens: Collide's design system (../../collide/design-system, the "@design-system" alias of vite.config.ts),
// read only (SPEC "Screens and layout"); never edited from here.
import "@design-system/styles.css";
import "./shell/aura.css";
import "./shell/shell.css";
import { App } from "./App";
import "./explorer/explorer.css";
import "./clipboard/clipboard.css";
import { applyTheme, loadPrefs } from "./shell/prefs";
import { bridgeSource } from "./explorer/source";
import "./picker/picker.css";

// The theme goes on <html> before the first paint, so the window does not flash another theme.
const prefs = loadPrefs();
applyTheme(prefs.theme, prefs.aura);

// R2-3: there is no picker page for any mode (test/R2-3-CONTRACT.md): `?picker=` is ignored, the page is the main app.
startApp();

function startApp() {
  void bridgeSource().then(
    (explorer) => render(explorer),
    () => render(null),
  );
}

// T3: in Electron the explorer's memory (explorer.json) is read before the first render, so pins and history are there
// from the start; the browser build reads localStorage synchronously.

function render(explorer: Awaited<ReturnType<typeof bridgeSource>>) {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App explorer={explorer} />
    </React.StrictMode>,
  );
}
