// SPDX-License-Identifier: AGPL-3.0-only
// The entry (index.html), in Electron (window.burst from the preload) and in a plain browser (dev server, e2e).
import React from "react";
import ReactDOM from "react-dom/client";
// The design tokens, read only through the "@design-system" alias of vite.config.ts. The fonts file is left out: it
// loads web fonts from the network (ISSUES 1), so the shell falls back to the system sans.
import "@design-system/tokens/colors.css";
import "@design-system/tokens/typography.css";
import "@design-system/tokens/spacing.css";
import "@design-system/tokens/effects.css";
import "./shell/shell.css";
import { App, type ClientRef } from "./App";
import { createStore, defaultState, installHook } from "./shell/store";
import { applyTheme, systemLook } from "./shell/theme";
import { applyStart, parseStart } from "./shell/url";
import { createClient } from "./data/client";
import { pageSources, resolveConfig } from "./data/config";
import { startSync } from "./data/sync";
import { eventsStore } from "./events/store";

const look = systemLook();
applyTheme(look);
const start = parseStart(window.location.search);
const initial = defaultState(look, start.now ?? new Date().toISOString(), start.now !== null);
const store = createStore(applyStart(initial, start));
installHook(store);
// The clock ticks every 30 s unless ?now= pinned it (now-line, planned vs missed).
if (!store.get().nowPinned) setInterval(() => store.set({ now: new Date().toISOString() }), 30_000);
const client: ClientRef = { current: null };
void resolveConfig(pageSources()).then((cfg) => {
  client.current = cfg ? createClient(cfg) : null;
  startSync(store, client.current);
  void eventsStore.load(cfg); // B10: personal events (CalDAV REPORT on the same Netting origin)
});
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App store={store} client={client} />
  </React.StrictMode>,
);
