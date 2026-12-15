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
  /** Stops every timer, request and subscription and closes IndexedDB; nothing runs after it. */
  close(): void;
}

export async function createWebPlatform(deps: WebPlatformDeps): Promise<WebPlatform> {
  const b = await createWebBridge({ host: deps.host, getToken: deps.getToken, libraries: deps.libraries, pcName: deps.pcName, version: pkg.version });
  const over = createBridgePlatform(() => b.bridge);
  const platform: Platform = {
    ...over,
    info: async () => ({ kind: "web", version: pkg.version }),
    // Not kept on the web (A): the index is rebuilt from the notes.
    searchCache: { load: async () => null, save: async () => undefined },
    settings: web.settings,
    libraryAdmin: web.libraryAdmin,
    integrations: web.integrations,
    // The page flushes its own tabs when it is hidden (start.tsx); there is no close to hold.
    onFlushRequest: () => () => undefined,
  };
  return { platform, close: () => b.close() };
}
