import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
import "./localhost-dns"; // H7: *.localhost -> loopback for the tests' own requests, as in Chromium

// Browser e2e (`pnpm e2e`), Chromium only, at the two phone sizes of the SPEC. Uses the preinstalled browser when present.
// The app under test is the PRODUCTION build served by the fake Netting server (`node fake/server.mjs`) under /hoard/,
// so the service worker, manifest and fonts are the real ones. The fake's port comes from HOARD_FAKE_PORT (default 4318).
// See TEST-CONTRACT.md.
const port = Number(process.env.HOARD_FAKE_PORT ?? 4318);
const preinstalled = "/opt/pw-browsers/chromium";

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  timeout: 60_000,
  reporter: "list",
  // H3: every spec shares one fake whose state (pairing, revoke, connection mode) is global, so specs run one at a time.
  workers: 1,
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "off",
    colorScheme: "dark",
    screenshot: "off",
    video: "off",
    launchOptions: existsSync(preinstalled) ? { executablePath: preinstalled } : {},
  },
  projects: [
    { name: "phone-390", use: { browserName: "chromium", viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: "phone-360", use: { browserName: "chromium", viewport: { width: 360, height: 800 }, hasTouch: true } },
  ],
  webServer: {
    command: "pnpm build && node fake/server.mjs",
    url: `http://localhost:${port}/api/v1/health`,
    env: { HOARD_FAKE_PORT: String(port) },
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
