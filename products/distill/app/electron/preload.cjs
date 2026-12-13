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

contextBridge.exposeInMainWorld("distill", {
  info: () => call("distill:info"),
  libraries: () => call("distill:libraries"),
  store: {
    list: (library, folder) => call("distill:store:list", library, folder),
    read: (library, path) => call("distill:store:read", library, path),
    create: (library, path, bytes) => call("distill:store:create", library, path, bytes),
    write: (library, path, bytes, opts) => call("distill:store:write", library, path, bytes, { baseRev: opts && opts.baseRev }),
    rename: (library, path, newName) => call("distill:store:rename", library, path, newName),
  },
  watch: (library, cb) => {
    if (typeof cb !== "function") throw new Error("invalid: watch needs a callback");
    const id = `w${++nextSub}`;
    subs.set(id, cb);
    call("distill:watch", library, id).catch(() => subs.delete(id));
    return () => {
      if (!subs.delete(id)) return;
      call("distill:unwatch", id).catch(() => undefined);
    };
  },
});
