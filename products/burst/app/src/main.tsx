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
import { App } from "./App";
import { createStore, defaultState, installHook } from "./shell/store";
import { applyTheme, systemLook } from "./shell/theme";

const look = systemLook();
applyTheme(look);
const store = createStore(defaultState(look));
installHook(store);
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App store={store} />
  </React.StrictMode>,
);
