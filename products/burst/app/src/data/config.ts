// SPDX-License-Identifier: AGPL-3.0-only
// Where the data comes from (B04). Electron: the main process names the Netting origin and token (window.burst.config(),
// the same origin its CSP allows). Browser dev / e2e: the fake server's URL from VITE_BURST_FAKE_URL (set by the
// Playwright config), with the fake's token `test-token` in development builds only. Otherwise: not configured.
import type { DataConfig } from "./client";

/** The fake's token, in development builds only: the literal sits inside an `import.meta.env.DEV` branch, which Vite
 *  replaces with `false` in production builds, so it is dropped from dist/ (checked by scripts/check-no-dev-token.mjs). */
export const DEV_TOKEN: string = import.meta.env.DEV ? "test-token" : "";

type BurstBridge = { config?: () => Promise<{ nettingUrl?: string | null; token?: string | null } | null> };

export interface ConfigSources {
  bridge?: BurstBridge | undefined;
  env: { url?: string; dev: boolean };
}

const clean = (u: string | null | undefined) => (u ? u.trim().replace(/\/+$/, "") : "");

/** Resolve the data config, or null when none is configured. */
export async function resolveConfig(src: ConfigSources): Promise<DataConfig | null> {
  if (src.bridge?.config) {
    try {
      const c = await src.bridge.config();
      if (c && clean(c.nettingUrl) && c.token) return { baseUrl: clean(c.nettingUrl), token: c.token };
    } catch {
      /* fall through: no config from the desktop shell */
    }
    return null;
  }
  const url = clean(src.env.url);
  if (url && src.env.dev && DEV_TOKEN) return { baseUrl: url, token: DEV_TOKEN };
  return null;
}

/** The sources of this page: window.burst (Electron preload) and the Vite env. */
export function pageSources(): ConfigSources {
  const w = window as unknown as { burst?: BurstBridge };
  return { bridge: w.burst, env: { url: import.meta.env.VITE_BURST_FAKE_URL as string | undefined, dev: import.meta.env.DEV } };
}
