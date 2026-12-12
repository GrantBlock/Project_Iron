// Frag — preload for the Frag window (sandboxed, context-isolated).
// Exposes `window.frag` (typed in src/native/bridge.ts) and nothing else: no Node, no ipcRenderer, no channel
// names in the page. A sandboxed preload can only require "electron", so the channel names are repeated here;
// src/native/preload.test.ts checks them against bridge.ts.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

/** Call the main process; a failure rejects with the main process's cause-and-fix message. */
async function call(channel, ...args) {
  const reply = await ipcRenderer.invoke(channel, ...args);
  if (!reply || reply.ok !== true) throw new Error(reply && typeof reply.error === "string" ? reply.error : "Frag's desktop shell did not answer. Restart Frag.");
  return reply.value;
}

contextBridge.exposeInMainWorld("frag", {
  engine: {
    status: () => call("frag:engine-status"),
    ask: (req) => call("frag:engine-ask", req),
  },
  settings: {
    get: () => call("frag:settings-get"),
    save: (settings) => call("frag:settings-save", settings),
    paths: () => call("frag:settings-paths"),
  },
  snap: {
    take: () => call("frag:snap-take"),
    onTaken: (listener) => {
      const wrapped = (_event, snapshot) => listener(snapshot);
      ipcRenderer.on("frag:snap-taken", wrapped);
      return () => ipcRenderer.removeListener("frag:snap-taken", wrapped);
    },
  },
  sync: {
    status: () => call("frag:sync-status"),
    list: () => call("frag:sync-list"),
    setPassword: (password) => call("frag:sync-set-password", password),
    onStatus: (listener) => {
      const wrapped = () => listener();
      ipcRenderer.on("frag:sync-changed", wrapped);
      return () => ipcRenderer.removeListener("frag:sync-changed", wrapped);
    },
  },
  threads: {
    save: (thread) => call("frag:threads-save", thread),
    list: () => call("frag:threads-list"),
  },
  view: {
    capture: (req) => call("frag:view-capture", req),
    onPruned: (listener) => {
      const wrapped = (_event, paths) => listener(Array.isArray(paths) ? paths.filter((p) => typeof p === "string") : []);
      ipcRenderer.on("frag:retention-pruned", wrapped);
      return () => ipcRenderer.removeListener("frag:retention-pruned", wrapped);
    },
  },
});
