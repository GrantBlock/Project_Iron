// Shatter — preload for the Shatter window (sandboxed, context-isolated).
// Exposes `window.shatter` (typed in src/native/bridge.ts) and nothing else: no Node, no ipcRenderer, no channel
// names in the page. A sandboxed preload can only require "electron", so the channel names are repeated here;
// src/native/preload.test.ts checks them against bridge.ts.
"use strict";

const electron = require("electron");
const { contextBridge, ipcRenderer } = electron;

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
  // T2: sessions of the Shatter host (in process on the host, over HTTP on a Connected PC).
  sessions: {
    list: () => call("shatter:sessions-list"),
    create: (input) => call("shatter:sessions-create", input),
    update: (id, patch) => call("shatter:sessions-update", id, patch),
    remove: (id) => call("shatter:sessions-remove", id),
    exportZip: (id) => call("shatter:sessions-export-zip", id),
    onEvent: (listener) => {
      // The page gets the event only, never the IPC event (it holds the sender).
      const wrapped = (_event, e) => listener(e);
      ipcRenderer.on("shatter:sessions-event", wrapped);
      return () => ipcRenderer.removeListener("shatter:sessions-event", wrapped);
    },
  },
  // T2: the host server's state and the access password (set only; never read back).
  host: {
    status: () => call("shatter:host-status"),
    setPassword: (password) => call("shatter:host-set-password", password),
  },
  dialog: {
    chooseFolder: (current) => call("shatter:dialog-choose-folder", current),
  },
  // T3: the mesh VPN (Tailscale in the main process). Never the Tailscale login.
  vpn: {
    status: () => call("shatter:vpn-status"),
    connect: () => call("shatter:vpn-connect"),
    disconnect: () => call("shatter:vpn-disconnect"),
    onChange: (listener) => {
      const wrapped = (_event, s) => listener(s);
      ipcRenderer.on("shatter:vpn-event", wrapped);
      return () => ipcRenderer.removeListener("shatter:vpn-event", wrapped);
    },
  },
  // T4: communal clips on the Shatter host, and the watched folders of Settings.
  clips: {
    list: (sessionId) => call("shatter:clips-list", sessionId),
    setActive: (sessionId) => call("shatter:clips-set-active", sessionId),
    onAdded: (listener) => {
      const wrapped = (_event, clip) => listener(clip);
      ipcRenderer.on("shatter:clip-added", wrapped);
      return () => ipcRenderer.removeListener("shatter:clip-added", wrapped);
    },
    // T5: a clip unpinned on any PC.
    onRemoved: (listener) => {
      const wrapped = (_event, e) => listener(e);
      ipcRenderer.on("shatter:clip-removed", wrapped);
      return () => ipcRenderer.removeListener("shatter:clip-removed", wrapped);
    },
  },
  // T5: this PC's Copies (clipboard capture in main), Pin, Unpin, Pull and the clip limits.
  clipboard: {
    copies: (sessionId) => call("shatter:clipboard-copies", sessionId),
    onChanged: (listener) => {
      const wrapped = () => listener();
      ipcRenderer.on("shatter:copies-changed", wrapped);
      return () => ipcRenderer.removeListener("shatter:copies-changed", wrapped);
    },
    pin: (clipId) => call("shatter:clipboard-pin", clipId),
    unpin: (sessionId, clipId) => call("shatter:clipboard-unpin", sessionId, clipId),
    clipText: (sessionId, clipId) => call("shatter:clipboard-clip-text", sessionId, clipId),
    open: (sessionId, clipId) => call("shatter:clipboard-open", sessionId, clipId),
    peerClips: (sessionId) => call("shatter:clipboard-peer-clips", sessionId),
    pull: (sessionId, pc, clipId) => call("shatter:clipboard-pull", sessionId, pc, clipId),
    limits: () => call("shatter:clipboard-limits"),
    setLimits: (limits) => call("shatter:clipboard-set-limits", limits),
  },
  collide: {
    folders: () => call("shatter:collide-folders"),
    saveFolders: (folders) => call("shatter:collide-save-folders", folders),
    // S2: a Collide tab's file (ids and paths only; main resolves and checks), and a dropped file's path.
    open: (ref) => call("shatter:collide-open", ref),
    save: (ref, bytes) => call("shatter:collide-save", ref, bytes),
    pathOf: (file) => {
      try {
        return (electron.webUtils && electron.webUtils.getPathForFile(file)) || "";
      } catch {
        return "";
      }
    },
  },
  // T6: summaries on the Shatter host and this PC's inbox (Unsorted).
  summaries: {
    list: (sessionId) => call("shatter:summaries-list", sessionId),
    body: (sessionId, summaryId) => call("shatter:summaries-body", sessionId, summaryId),
    add: (sessionId, summary) => call("shatter:summaries-add", sessionId, summary),
    onAdded: (listener) => {
      const wrapped = (_event, summary) => listener(summary);
      ipcRenderer.on("shatter:summary-added", wrapped);
      return () => ipcRenderer.removeListener("shatter:summary-added", wrapped);
    },
  },
  inbox: {
    unsorted: () => call("shatter:inbox-unsorted"),
    onUnsorted: (listener) => {
      const wrapped = (_event, rows) => listener(rows);
      ipcRenderer.on("shatter:inbox-unsorted-changed", wrapped);
      return () => ipcRenderer.removeListener("shatter:inbox-unsorted-changed", wrapped);
    },
  },
  // T7: source shortcuts (shortcuts.json on the host); opening sends ids only, main reads and checks the target.
  shortcuts: {
    list: (sessionId) => call("shatter:shortcuts-list", sessionId),
    save: (sessionId, list) => call("shatter:shortcuts-save", sessionId, list),
    open: (sessionId, shortcutId) => call("shatter:shortcuts-open", sessionId, shortcutId),
    openWindow: (sessionId, shortcutId) => call("shatter:shortcuts-open-window", sessionId, shortcutId),
    setInput: (webContentsId, control) => call("shatter:shortcuts-set-input", webContentsId, control),
  },
  // T8: embedded VNC. Ids only for opening (main reads and checks the shortcut); the bytes of a view go both ways.
  vnc: {
    open: (sessionId, shortcutId, port, options) => call("shatter:vnc-open", sessionId, shortcutId, port, options),
    send: (id, data) => call("shatter:vnc-send", id, data),
    close: (id) => call("shatter:vnc-close", id),
    password: (id) => call("shatter:vnc-password", id),
    onData: (listener) => {
      const wrapped = (_event, id, data) => listener(id, data);
      ipcRenderer.on("shatter:vnc-data", wrapped);
      return () => ipcRenderer.removeListener("shatter:vnc-data", wrapped);
    },
    onClosed: (listener) => {
      const wrapped = (_event, id, reason) => listener(id, reason);
      ipcRenderer.on("shatter:vnc-closed", wrapped);
      return () => ipcRenderer.removeListener("shatter:vnc-closed", wrapped);
    },
  },
  // T9: Open port. Main scans and checks the node against the mesh; `shatter open-port` arrives as onOpen.
  ports: {
    scan: (node) => call("shatter:ports-scan", node),
    connect: (sessionId, node, port, kind) => call("shatter:ports-connect", sessionId, node, port, kind),
    onOpen: (listener) => {
      const wrapped = (_event, e) => listener(e);
      ipcRenderer.on("shatter:port-open", wrapped);
      return () => ipcRenderer.removeListener("shatter:port-open", wrapped);
    },
  },
  // T10: saved chats (saved-chats.json on the host); the helper request sends ids only, main reads and checks the chat.
  chats: {
    list: (sessionId) => call("shatter:chats-list", sessionId),
    save: (sessionId, list) => call("shatter:chats-save", sessionId, list),
    showChat: (sessionId, chatId) => call("shatter:chats-open", sessionId, chatId),
  },
  // S13: this PC's Project Iron demo launcher, through main (names only; main builds every URL).
  builds: {
    status: () => call("shatter:builds-status"),
    start: (name) => call("shatter:builds-start", name),
    stop: (name) => call("shatter:builds-stop", name),
  },
  // S6: Settings → Frag (frag.json per PC).
  frag: {
    settings: () => call("shatter:frag-settings"),
    saveSettings: (v) => call("shatter:frag-save-settings", v),
  },
});
