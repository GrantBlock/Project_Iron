// Shatter — preload for the Shatter window (sandboxed, context-isolated).
// Exposes `window.shatter` (typed in src/native/bridge.ts) and nothing else: no Node, no ipcRenderer, no channel
// names in the page. A sandboxed preload can only require "electron", so the channel names are repeated here;
// src/native/preload.test.ts checks them against bridge.ts.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

/** Call the main process; a failure rejects with the main process's cause-and-fix message. */
async function call(channel, ...args) {
  const reply = await ipcRenderer.invoke(channel, ...args);
  if (!reply || reply.ok !== true) throw new Error(reply && typeof reply.error === "string" ? reply.error : "Shatter's desktop shell did not answer. Restart Shatter.");
  return reply.value;
}

contextBridge.exposeInMainWorld("shatter", {
  settings: {
    get: () => call("shatter:settings-get"),
    save: (settings) => call("shatter:settings-save", settings),
  },
});
