// SPDX-License-Identifier: AGPL-3.0-only
// Jolt — preload for the Jolt window (sandboxed, context-isolated).
// Exposes `window.jolt` (typed in src/native/bridge.ts) and nothing else: no Node, no ipcRenderer, no channel
// names in the page. A sandboxed preload can only require "electron", so the channel names are repeated here;
// the "preload" tests in src/native/native.test.ts check them against bridge.ts.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

/** Call the main process; a failure rejects with the main process's cause-and-fix message. */
async function call(channel, ...args) {
  const reply = await ipcRenderer.invoke(channel, ...args);
  if (!reply || reply.ok !== true) throw new Error(reply && typeof reply.error === "string" ? reply.error : "Jolt's desktop shell did not answer. Restart Jolt.");
  return reply.value;
}

contextBridge.exposeInMainWorld("jolt", {
  settings: {
    get: () => call("jolt:settings-get"),
    save: (settings) => call("jolt:settings-save", settings),
  },
  // T2: the Netting state of the main process's Agent client: exactly { state, coreReachable }.
  netting: {
    status: () => call("jolt:netting-status"),
    onStatus: (cb) => {
      if (typeof cb !== "function") throw new TypeError("onStatus needs a function.");
      const listener = (_event, s) => cb({ state: s.state, coreReachable: s.coreReachable });
      ipcRenderer.on("jolt:netting-changed", listener);
      return () => ipcRenderer.removeListener("jolt:netting-changed", listener);
    },
  },
});
