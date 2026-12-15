// SPDX-License-Identifier: AGPL-3.0-only
// T13: the configured web platform (test/T13-CONTRACT.md "The web platform and the session"). The `web` stub of src/platform/web.ts stays
// as T1 left it; this one runs the desktop's checked platform over the in-page bridge (bridge.ts): Shared libraries only (A), the T8 sync
// layer with its cache and queue in IndexedDB `distill`, AI through the host only (A), ink. Integrations, settings, library admin and the
// search cache are what the web stub says (none on the web, A).
import pkg from "../../package.json";
import { createBridgePlatform } from "../platform/desktop";
import type { Platform } from "../platform/types";
import { web } from "../platform/web";
import { createWebBridge } from "./bridge";
import type { WebLibrary } from "./libraries";

export interface WebPlatformDeps {
  /** The Netting API base, with /v1. */
  host: string;
  /** The device token, asked at every request; never kept. */
  getToken: () => Promise<string>;
  libraries?: WebLibrary[];
  pcName?: string;
}

export interface WebPlatform {
  platform: Platform;
  /** The in-page bridge's members (`state().web.bridge`). */
  members: string[];
  /**
   * Review r1 must-fix 1: puts every tab's text on the host now (the app registers its flush through `platform.onFlushRequest`); true when
   * everything is saved. Called when the page is hidden, on pagehide, before the way back to Hoard and before an unmount.
   */
  flush(): Promise<boolean>;
  /** Stops every timer, aborts every request in flight and closes IndexedDB (resolves when it is closed); nothing runs after it. */
  close(): Promise<void>;
}

export async function createWebPlatform(deps: WebPlatformDeps): Promise<WebPlatform> {
  const b = await createWebBridge({ host: deps.host, getToken: deps.getToken, libraries: deps.libraries, pcName: deps.pcName, version: pkg.version });
  const over = createBridgePlatform(() => b.bridge);
  let flusher: (() => Promise<boolean>) | null = null;
  const platform: Platform = {
    ...over,
    info: async () => ({ kind: "web", version: pkg.version }),
    // Not kept on the web (A): the index is rebuilt from the notes.
    searchCache: { load: async () => null, save: async () => undefined },
    settings: web.settings,
    libraryAdmin: web.libraryAdmin,
    integrations: web.integrations,
    // T16: the page records (getUserMedia, MediaRecorder); transcription goes through the host module in the page, as the desktop's main process
    // does. Not bridge members: the pinned list of T13 (WEB_BRIDGE_MEMBERS) stays as it is (ISSUES).
    audio: { status: async () => ({ available: true }) },
    transcribe: b.transcribe,
    // Review r1 must-fix 1: the app's flush (every tab's text to the host), called by `flush()` below; the web entry and mountDistill call it
    // when the page is hidden, on pagehide, before the way back to Hoard and before an unmount (there is no window close to hold on the web).
    onFlushRequest: (fn) => {
      flusher = fn;
      return () => {
        if (flusher === fn) flusher = null;
      };
    },
  };
  const flush = async () => {
    try {
      return flusher ? await flusher() : true;
    } catch {
      return false;
    }
  };
  return { platform, members: b.members, flush, close: () => b.close() };
}
