// SPDX-License-Identifier: AGPL-3.0-only
// Distill — preload for the Distill window (sandboxed, context-isolated).
// Exposes `window.distill` (typed in src/platform/desktop.ts) and nothing else: no Node, no ipcRenderer.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

async function call(channel, ...args) {
  const reply = await ipcRenderer.invoke(channel, ...args);
  if (!reply || reply.ok !== true) throw new Error(reply && typeof reply.error === "string" ? reply.error : "Distill's desktop shell did not answer. Restart Distill.");
  return reply.value;
}

contextBridge.exposeInMainWorld("distill", {
  info: () => call("distill:info"),
  libraries: () => call("distill:libraries"),
});
