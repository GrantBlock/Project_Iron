import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

// Chromium only. Uses the preinstalled browser when present (cloud box); otherwise Playwright's own downloaded Chromium.
const preinstalled = "/opt/pw-browsers/chromium";

export default defineConfig({
  testDir: "e2e",
  // T2: starts the fake core and Agent for the browser specs (e2e/global-setup.ts, ports in e2e/fakes-control.ts).
  globalSetup: "./e2e/global-setup.ts",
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
