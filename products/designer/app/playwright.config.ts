import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

// `pnpm e2e` builds, then runs e2e/ against `next start` on 127.0.0.1:4340 (loopback only).
// Uses the preinstalled Chromium when present (cloud box); do not run `playwright install` there.
// The server always runs in Demo mode: placeholder keys override any .env.local, so e2e never
// makes a paid call. Saved models go to a temporary folder (not app/.data), removed by
// e2e/global-teardown.ts.
const preinstalled = "/opt/pw-browsers/chromium";
const port = 4340;
// Set once in the runner's process; workers and the teardown read the same value.
process.env.DESIGNER_E2E_DATA_DIR ??= path.join(os.tmpdir(), `designer-e2e-${process.pid}`);
const dataDir = process.env.DESIGNER_E2E_DATA_DIR;

export default defineConfig({
  testDir: "e2e",
  globalTeardown: "./e2e/global-teardown.ts",
  workers: 2,
  use: {
    trace: "off",
    browserName: "chromium",
    baseURL: `http://127.0.0.1:${port}`,
    launchOptions: existsSync(preinstalled) ? { executablePath: preinstalled } : {},
  },
  webServer: {
    command: `pnpm exec next start --hostname 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      MESHY_API_KEY: "[Meshy API key]",
      ANTHROPIC_API_KEY: "[Anthropic API key]",
      DESIGNER_DATA_DIR: dataDir,
    },
  },
});
