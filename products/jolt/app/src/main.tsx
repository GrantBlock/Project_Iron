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

// T8: `?picker=<requestId>` is a Picker page (Electron: its own always-on-top window; browser build: the page alone). It
// renders only the Picker and asks the main process for nothing else.
const pickerId = new URLSearchParams(window.location.search).get("picker");
if (pickerId) {
  const api = defaultPickerApi(pickerId);
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <PickerPage api={api} />
    </React.StrictMode>,
  );
} else {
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
