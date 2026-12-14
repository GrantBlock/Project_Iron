// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

// Browser e2e (`pnpm e2e`): the Vite dev server on 1420, Chromium only. Uses the preinstalled browser when present.
const preinstalled = "/opt/pw-browsers/chromium";

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  timeout: 120_000,
  use: {
    baseURL: "http://localhost:1420",
    trace: "off",
    launchOptions: existsSync(preinstalled) ? { executablePath: preinstalled } : {},
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:1420",
    reuseExistingServer: true,
  },
});
