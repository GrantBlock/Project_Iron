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
import "./sidebar/sidebar.css";
import { App, type ClientRef } from "./App";
import { createStore, defaultState, installHook } from "./shell/store";
import { applyTheme, systemLook } from "./shell/theme";
import { applyStart, parseStart } from "./shell/url";
import { createClient } from "./data/client";
import { pageSources, resolveConfig } from "./data/config";
import { startSync } from "./data/sync";
import { pageBackend, startPersist, withSettings } from "./shell/persist";
import { pickThisDevice } from "./sidebar/thisDevice";
import { eventsStore } from "./events/store";

type ShellConfig = { config?: () => Promise<{ thisDeviceId?: string | null } | null> };

async function boot() {
  const look = systemLook();
  applyTheme(look);
  const start = parseStart(window.location.search);
  // B06: saved view / lanes / scope / filters, and "this device", before the store and the hook exist.
  const backend = pageBackend();
  const bridge = (window as unknown as { burst?: ShellConfig }).burst;
  const [saved, shell] = await Promise.all([backend.load(), bridge?.config ? bridge.config().catch(() => null) : Promise.resolve(null)]);
  const thisDeviceId = pickThisDevice({ search: window.location.search, shell: shell?.thisDeviceId, env: import.meta.env.VITE_BURST_THIS_DEVICE as string | undefined });
  const initial = withSettings({ ...defaultState(look, start.now ?? new Date().toISOString(), start.now !== null), thisDeviceId }, saved);
  // B05 URL params (view, date, week, lanes) win over saved settings.
  const store = createStore(applyStart(initial, start));
  installHook(store);
  startPersist(store, backend);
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
}

void boot();
