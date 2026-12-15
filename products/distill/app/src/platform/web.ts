// SPDX-License-Identifier: AGPL-3.0-only
// The web stub of the platform interface (T1): info() only; every other member throws "not available on web".
// Imports nothing from Electron or the preload bridge.
import pkg from "../../package.json";
import type { Platform } from "./types";

export const notOnWeb = (what: string): never => {
  throw new Error(`${what} is not available on web`);
};

export const web: Platform = {
  info: async () => ({ kind: "web", version: pkg.version }),
  libraries: () => notOnWeb("Libraries"),
  store: {
    list: () => notOnWeb("The store"),
    read: () => notOnWeb("The store"),
    create: () => notOnWeb("The store"),
    write: () => notOnWeb("The store"),
    rename: () => notOnWeb("The store"),
    mkdir: () => notOnWeb("The store"),
    move: () => notOnWeb("The store"),
    delete: () => notOnWeb("The store"),
    restore: () => notOnWeb("The store"),
    listTrash: () => notOnWeb("The store"),
    purge: () => notOnWeb("The store"),
    transfer: () => notOnWeb("The store"),
  },
  watch: () => notOnWeb("Watching files"),
  onFlushRequest: () => notOnWeb("Flush on close"),
  sync: {
    state: async () => null,
    onChange: () => notOnWeb("Sync"),
    conflict: () => notOnWeb("Sync"),
    resolve: () => notOnWeb("Sync"),
  },
  jolt: { resolveConflict: () => notOnWeb("Jolt's conflict window") },
  searchCache: {
    load: async () => notOnWeb("The search cache"),
    save: async () => notOnWeb("The search cache"),
  },
  settings: {
    load: async () => null,
    save: async () => notOnWeb("Settings"),
  },
  libraryAdmin: {
    list: async () => notOnWeb("Library settings"),
    add: async () => notOnWeb("Library settings"),
    remove: async () => notOnWeb("Library settings"),
    rename: async () => notOnWeb("Library settings"),
    pick: async () => notOnWeb("Library settings"),
  },
  integrations: {
    status: async () => ({ agent: false, host: false }),
    jolt: { pick: async () => notOnWeb("Jolt"), reveal: async () => notOnWeb("Jolt") },
    apps: { open: async () => notOnWeb("Send to Collide") },
    clips: async () => notOnWeb("Jolt clips"),
    listClips: async () => notOnWeb("Jolt clips"),
    frag: { sessions: async () => notOnWeb("Frag"), session: async () => notOnWeb("Frag") },
  },
  ink: { status: async () => ({ available: false }) },
  audio: { status: async () => ({ available: false }) },
  transcribe: {
    status: async () => ({ host: false, model: null }),
    start: async () => notOnWeb("Transcription"),
    job: async () => notOnWeb("Transcription"),
  },
  ai: {
    status: async () => null,
    run: async () => notOnWeb("AI"),
  },
};
