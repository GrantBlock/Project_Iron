// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

// Browser e2e (`pnpm e2e`), Chromium only; uses the preinstalled browser when present. B04: starts the fake Netting
// server (`pnpm fake`, fixed port) and the Vite dev server with the fake's URL (VITE_BURST_FAKE_URL), and gives the
// specs the same URL as BURST_FAKE_URL. Ports: BURST_FAKE_PORT (default 4317) and BURST_APP_PORT (default 1420), so
// two worktrees can run side by side.
const preinstalled = "/opt/pw-browsers/chromium";
const fakePort = Number(process.env.BURST_FAKE_PORT || 4317);
const appPort = Number(process.env.BURST_APP_PORT || 1420);
const fakeUrl = `http://127.0.0.1:${fakePort}`;
const appUrl = `http://localhost:${appPort}`;
process.env.BURST_FAKE_URL = fakeUrl;

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  timeout: 120_000,
  // One worker (B07, B08 r3): every spec shares the one fake server, and a spec's POST /__test/reset in another worker
  // would wipe this spec's recorded calls, or b08's event posted while the socket was down, mid-test.
  workers: 1,
  use: {
    baseURL: appUrl,
    trace: "off",
    launchOptions: existsSync(preinstalled) ? { executablePath: preinstalled } : {},
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: [
    {
      command: "pnpm fake",
      url: `${fakeUrl}/__test/clock`,
      env: { BURST_FAKE_PORT: String(fakePort) },
      reuseExistingServer: false,
    },
    {
      command: `pnpm dev --port ${appPort}`,
      url: appUrl,
      env: { VITE_BURST_FAKE_URL: fakeUrl },
      reuseExistingServer: false,
    },
  ],
});
