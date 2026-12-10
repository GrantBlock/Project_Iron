import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

// `pnpm e2e` builds, then runs e2e/ against `next start` on :4340.
// Uses the preinstalled Chromium when present (cloud box); do not run `playwright install` there.
// The server always runs in Demo mode: placeholder keys override any .env.local, so e2e never
// makes a paid call. Saved models go to a temporary folder, not app/.data.
const preinstalled = "/opt/pw-browsers/chromium";
const port = 4340;
const dataDir = path.join(os.tmpdir(), `designer-e2e-${process.pid}`);

export default defineConfig({
  testDir: "e2e",
  workers: 2,
  use: {
    trace: "off",
    browserName: "chromium",
    baseURL: `http://localhost:${port}`,
    launchOptions: existsSync(preinstalled) ? { executablePath: preinstalled } : {},
  },
  webServer: {
    command: `pnpm exec next start --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      MESHY_API_KEY: "[Meshy API key]",
      ANTHROPIC_API_KEY: "[Anthropic API key]",
      DESIGNER_DATA_DIR: dataDir,
    },
  },
});
