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

// Watch subscriptions (T5): the main process sends "distill:watch-event" with the subscription id.
const subs = new Map();
let nextSub = 0;
ipcRenderer.on("distill:watch-event", (_event, id, e) => {
  const cb = subs.get(id);
  if (cb && e && typeof e.type === "string" && typeof e.path === "string") cb({ type: e.type, path: e.path });
});

// Close/quit flush (T5, review r1 must-fix 1): the main process holds the window's close, sends "distill:flush" with a
// token and waits (bounded) for "distill:flushed" with the same token and whether every note's text is on disk.
let flushHandler = null;
ipcRenderer.on("distill:flush", async (_event, token) => {
  let clean = true;
  try {
    if (flushHandler) clean = (await flushHandler()) === true;
  } catch {
    clean = false;
  }
  ipcRenderer.send("distill:flushed", token, clean);
});

// T8: sync snapshots ("distill:sync-event" with the subscription id). `window.distill.jolt` is not exposed: the page
// then asks its in-app conflict window (the fake Jolt of ISSUES 8) until the real Jolt call comes through the Agent.
const syncSubs = new Map();
let nextSyncSub = 0;
ipcRenderer.on("distill:sync-event", (_event, id, s) => {
  const cb = syncSubs.get(id);
  if (cb) cb(s);
});

contextBridge.exposeInMainWorld("distill", {
  info: () => call("distill:info"),
  libraries: () => call("distill:libraries"),
  store: {
    list: (library, folder) => call("distill:store:list", library, folder),
    read: (library, path) => call("distill:store:read", library, path),
    // T10: an AI-origin write carries { origin: "ai" } (the store's write gate); a user's write is exactly as before.
    create: (library, path, bytes, opts) =>
      opts && opts.origin !== undefined ? call("distill:store:create", library, path, bytes, { origin: opts.origin }) : call("distill:store:create", library, path, bytes),
    write: (library, path, bytes, opts) =>
      call("distill:store:write", library, path, bytes, opts && opts.origin !== undefined ? { baseRev: opts.baseRev, origin: opts.origin } : { baseRev: opts && opts.baseRev }),
    rename: (library, path, newName) => call("distill:store:rename", library, path, newName),
    // T4: the sidebar's members.
    mkdir: (library, path) => call("distill:store:mkdir", library, path),
    move: (library, path, to) => call("distill:store:move", library, path, to),
    delete: (library, path) => call("distill:store:delete", library, path),
    restore: (library, trashPath) => call("distill:store:restore", library, trashPath),
    listTrash: (library) => call("distill:store:listTrash", library),
    purge: (library, trashPath) => call("distill:store:purge", library, trashPath),
    transfer: (fromLibrary, path, toLibrary, toPath) => call("distill:store:transfer", fromLibrary, path, toLibrary, toPath),
  },
  watch: (library, cb, onError) => {
    if (typeof cb !== "function") throw new Error("invalid: watch needs a callback");
    const id = `w${++nextSub}`;
    subs.set(id, cb);
    call("distill:watch", library, id).catch((e) => {
      // The watch did not start: drop it and tell the page, so it can try again (review r1 item 7).
      if (subs.delete(id) && typeof onError === "function") onError(e instanceof Error ? e.message : String(e));
    });
    return () => {
      if (!subs.delete(id)) return;
      call("distill:unwatch", id).catch(() => undefined);
    };
  },
  sync: {
    state: () => call("distill:sync:state"),
    onChange: (cb) => {
      if (typeof cb !== "function") throw new Error("invalid: onChange needs a callback");
      const id = `s${++nextSyncSub}`;
      syncSubs.set(id, cb);
      call("distill:sync:subscribe", id).catch(() => syncSubs.delete(id));
      return () => {
        if (!syncSubs.delete(id)) return;
        call("distill:sync:unsubscribe", id).catch(() => undefined);
      };
    },
    conflict: (library, path) => call("distill:sync:conflict", library, path),
    resolve: (library, path, resolution) => call("distill:sync:resolve", library, path, resolution),
  },
  // T7: the search index cache text (<userData>/search-index/index.json).
  searchCache: {
    load: () => call("distill:search-cache:load"),
    save: (text) => call("distill:search-cache:save", text),
  },
  // T14: per-device settings and Settings › Libraries. A key goes out only inside `settings.save`; nothing sends one back.
  settings: {
    load: () => call("distill:settings:load"),
    save: (input) => call("distill:settings:save", input),
  },
  libraryAdmin: {
    list: () => call("distill:libraries:list"),
    add: (input) => call("distill:libraries:add", input),
    remove: (id) => call("distill:libraries:remove", id),
    rename: (id, name) => call("distill:libraries:rename", id, name),
    pick: () => call("distill:libraries:pick"),
  },
  // T9: Jolt and Collide through the Netting Agent, clips and Frag through the Netting core (main process); no token or disk path here.
  integrations: {
    status: () => call("distill:integrations:status"),
    jolt: {
      pick: (req) => call("distill:integrations:jolt-pick", req),
      reveal: (req) => call("distill:integrations:jolt-reveal", req),
    },
    apps: { open: (req) => call("distill:integrations:apps-open", req) },
    clips: (limit) => call("distill:integrations:clips", limit),
    frag: {
      sessions: () => call("distill:integrations:frag-sessions"),
      session: (id) => call("distill:integrations:frag-session", id),
    },
  },
  // T10: AI through Netting core or the device's own Claude connection (main process). The page sends the request and gets
  // { service, text } back; no key, token or URL ever comes this way.
  // T12: the pen is offered only where the bridge declares ink (test/T12-CONTRACT.md); the drawing is saved through store.
  ink: { version: 1 },
  // T16: the page records with its own MediaRecorder (no IPC); transcription goes through the Netting core only (main process).
  audio: { version: 1 },
  transcribe: {
    status: () => call("distill:transcribe:status"),
    start: (req) => call("distill:transcribe:start", req),
    job: (id) => call("distill:transcribe:job", id),
  },
  ai: {
    status: () => call("distill:ai:status"),
    run: (req) => call("distill:ai:run", req),
  },
  onFlush: (fn) => {
    if (typeof fn !== "function") throw new Error("invalid: onFlush needs a function");
    flushHandler = fn;
    return () => {
      if (flushHandler === fn) flushHandler = null;
    };
  },
});
