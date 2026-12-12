// T8b: Frag's bridge in Shatter's page: window.fragHost (src/frag/host.ts and FragAdapter.tsx use it). A second preload,
// registered for the default session in electron/frag-main.cjs, so Shatter's own preload.cjs and window.shatter stay as
// they are. The web views live in the "shatter-web" partition, which gets no preload at all.
// Sandboxed: it can only require "electron", so the channel names are repeated here (src/frag/main.ts FRAG_CHANNELS;
// src/frag/preload.test.ts keeps them equal).
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const NO_ANSWER = "Frag's desktop shell did not answer. Restart Shatter.";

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
  pin: (req) => call("frag:pin", req),
});
