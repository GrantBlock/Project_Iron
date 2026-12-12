// T8a: Frag's bridge in Collide's pages: window.fragHost (src/frag/host.ts uses it). A second preload, registered for
// Collide's session in electron/main.cjs, so Collide's own preload.cjs and window.collide stay as they are.
// Sandboxed: it can only require "electron", so the channel names are repeated here (src/frag/main.ts FRAG_CHANNELS;
// src/frag/preload.test.ts keeps them equal).
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const NO_ANSWER = "Frag's desktop shell did not answer. Restart Collide.";

async function call(channel, ...args) {
  const reply = await ipcRenderer.invoke(channel, ...args);
  if (reply && typeof reply === "object" && reply.ok === true) return reply.value;
  if (reply && typeof reply === "object" && typeof reply.error === "string") throw new Error(reply.error);
  throw new Error(NO_ANSWER);
}

contextBridge.exposeInMainWorld("fragHost", {
  capture: (rect) => call("frag:capture", rect),
  ask: (req) => call("frag:ask", req),
  status: () => call("frag:status"),
});
