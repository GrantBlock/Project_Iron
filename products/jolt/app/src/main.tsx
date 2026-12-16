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
import { PickerPage } from "./picker/Picker";
import { defaultPickerApi } from "./shell/netting";

// The theme goes on <html> before the first paint, so the window does not flash another theme.
const prefs = loadPrefs();
applyTheme(prefs.theme, prefs.aura);

// T8: `?picker=<requestId>` of a Save request is the Save picker page (Electron: its own always-on-top window; browser build:
// the page alone), until R2-3. R2-2: a pick request has no picker page: any other `?picker=` is the normal main app.
const pickerId = new URLSearchParams(window.location.search).get("picker");
if (pickerId) {
  const api = defaultPickerApi(pickerId);
  api.request().then(
    (req) => (req?.mode === "save" ? renderPicker(api) : startApp()),
    () => startApp(),
  );
} else startApp();

function renderPicker(api: ReturnType<typeof defaultPickerApi>) {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <PickerPage api={api} />
    </React.StrictMode>,
  );
}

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
