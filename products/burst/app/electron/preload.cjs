// SPDX-License-Identifier: AGPL-3.0-only
// Burst — preload for the Burst window (sandboxed, context-isolated).
// Exposes `window.burst` and nothing else: no Node, no ipcRenderer.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

async function call(channel, ...args) {
  const reply = await ipcRenderer.invoke(channel, ...args);
  if (!reply || reply.ok !== true) throw new Error(reply && typeof reply.error === "string" ? reply.error : "Burst's desktop shell did not answer. Restart Burst.");
  return reply.value;
}

contextBridge.exposeInMainWorld("burst", {
  info: () => call("burst:info"),
  config: () => call("burst:config"),
  // B06: saved view, lanes, scope and filters (<userData>/settings.json, validated by the main process).
  settings: () => call("burst:settings"),
  saveSettings: (value) => call("burst:save-settings", value),
});
