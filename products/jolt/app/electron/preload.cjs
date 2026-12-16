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

// R2-7: the main process adds this argument to the main window only, and only while it runs the fakes (DEMO_CONTROL_ARG
// in src/native/bridge.ts); then window.jolt.demo is the "Netting offline" switch's control. Otherwise there is no `demo`.
const DEMO_CONTROL_ARG = "--jolt-demo-control";
const demoControl = Array.isArray(process.argv) && process.argv.includes(DEMO_CONTROL_ARG);

const jolt = {
  settings: {
    get: () => call("jolt:settings-get"),
    save: (settings) => call("jolt:settings-save", settings),
  },
  // T9: Settings' view of the Agent in use; the main process checks the denylist.
  agent: {
    info: () => call("jolt:agent-info"),
    enrolCode: () => call("jolt:agent-enrol-code"),
    newEnrolCode: () => call("jolt:agent-enrol-new"),
    denylist: () => call("jolt:agent-denylist"),
    saveDenylist: (list) => call("jolt:agent-denylist-save", list),
    clipLimits: () => call("jolt:agent-clip-limits"),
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
  // T3: Shared through the main process's Agent client; the main process checks every argument.
  shared: {
    call: (op, args) => call("jolt:shared-call", op, args),
    onChanged: (cb) => {
      if (typeof cb !== "function") throw new TypeError("onChanged needs a function.");
      const listener = (_event, path) => cb(typeof path === "string" ? path : undefined);
      ipcRenderer.on("jolt:shared-changed", listener);
      return () => ipcRenderer.removeListener("jolt:shared-changed", listener);
    },
  },
  // T3: pins, open counts and history in explorer.json (user-data folder).
  explorer: {
    load: () => call("jolt:explorer-load"),
    save: (memory) => call("jolt:explorer-save", memory),
  },
  // T3: files on this PC's disk: upload from paths, Add files (native dialog), Download (native save dialog).
  files: {
    upload: (args) => call("jolt:files-upload", args),
    pick: () => call("jolt:files-pick"),
    // T9b: Add photos / Add snip: the main process's image dialog (or setNextPick under JOLT_E2E).
    pickImages: (args) => call("jolt:files-pick-images", args),
    save: (args) => call("jolt:files-save", args),
  },
  // T3: resolveConflict's window.
  conflict: {
    onRequest: (cb) => {
      if (typeof cb !== "function") throw new TypeError("onRequest needs a function.");
      const listener = (_event, id, view) => cb(id, view);
      ipcRenderer.on("jolt:conflict-request", listener);
      return () => ipcRenderer.removeListener("jolt:conflict-request", listener);
    },
    answer: (id, choice) => call("jolt:conflict-answer", id, choice),
  },
  // T6: this PC's clip history through the main process (masked and blocked clips arrive as stubs only).
  clipboard: {
    list: () => call("jolt:clipboard-list"),
    onChanged: (cb) => {
      if (typeof cb !== "function") throw new TypeError("onChanged needs a function.");
      const listener = (_event, change) => cb(change);
      ipcRenderer.on("jolt:clipboard-changed", listener);
      return () => ipcRenderer.removeListener("jolt:clipboard-changed", listener);
    },
    content: (id) => call("jolt:clipboard-content", id),
    write: (p) => call("jolt:clipboard-write", p),
    delete: (id) => call("jolt:clipboard-delete", id),
    clear: () => call("jolt:clipboard-clear"),
  },
  // T7: pins and other PCs' clips through the main process (another PC's clip has no content until Pull).
  pins: {
    list: () => call("jolt:pins-list"),
    peers: (deviceId) => call("jolt:pins-peers", deviceId),
    pin: (clipId, label) => call("jolt:pins-pin", clipId, label),
    unpin: (pinId) => call("jolt:pins-unpin", pinId),
    blob: (pinId) => call("jolt:pins-blob", pinId),
    pull: (deviceId, clipId) => call("jolt:pins-pull", deviceId, clipId),
    onChanged: (cb) => {
      if (typeof cb !== "function") throw new TypeError("onChanged needs a function.");
      const listener = (_event, change) => cb(change);
      ipcRenderer.on("jolt:pins-changed", listener);
      return () => ipcRenderer.removeListener("jolt:pins-changed", listener);
    },
  },
  // T8: a picker window's own request (the main process binds it to this window: no request id crosses from the page).
  picker: {
    request: () => call("jolt:picker-call", "request", []),
    devices: () => call("jolt:picker-call", "devices", []),
    answer: (result) => call("jolt:picker-call", "answer", [result]),
    save: (target) => call("jolt:picker-call", "save", [target]),
  },
  // T4: This PC through the main process's Agent client (paths below the Local root only; the main process checks them).
  local: {
    call: (op, args) => call("jolt:local-call", op, args),
  },
  // T4 (J8): the page's key-file log entries (pattern and action, never a name) for the main process's copy.
  keyfile: {
    report: (entry) => call("jolt:keyfile-report", entry),
  },
  // T8: host apps' registrations waiting for the user (the approval prompt) and their `open` requests (main window).
  hostApps: {
    registrations: () => call("jolt:hostapps-list"),
    decide: (id, allow) => call("jolt:hostapps-decide", id, allow),
    onChanged: (cb) => {
      if (typeof cb !== "function") throw new TypeError("onChanged needs a function.");
      const listener = () => cb();
      ipcRenderer.on("jolt:hostapps-changed", listener);
      return () => ipcRenderer.removeListener("jolt:hostapps-changed", listener);
    },
    onOpen: (cb) => {
      if (typeof cb !== "function") throw new TypeError("onOpen needs a function.");
      const listener = (_event, item) => cb(item);
      ipcRenderer.on("jolt:hostapps-open", listener);
      return () => ipcRenderer.removeListener("jolt:hostapps-open", listener);
    },
    // R2-2: their pick requests: the open picks, and Open in <Host> (references only) or cancel (null).
    requests: () => call("jolt:requests-list"),
    answerRequest: (requestId, refs) => call("jolt:requests-answer", requestId, refs),
    onRequestsChanged: (cb) => {
      if (typeof cb !== "function") throw new TypeError("onRequestsChanged needs a function.");
      const listener = () => cb();
      ipcRenderer.on("jolt:requests-changed", listener);
      return () => ipcRenderer.removeListener("jolt:requests-changed", listener);
    },
  },
};

if (demoControl) {
  jolt.demo = {
    coreOnline: () => call("jolt:demo-core-online"),
    setCoreOnline: (online) => call("jolt:demo-set-core-online", online),
  };
}

contextBridge.exposeInMainWorld("jolt", jolt);
