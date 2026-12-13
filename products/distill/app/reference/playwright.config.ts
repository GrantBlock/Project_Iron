// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { APP_PORT, DESIGN_PATH, DESIGN_PORT, OUT_DIR, type RefOptions } from "./targets";

// The reference harness (T1, as Collide's/Jolt's): every spec in specs/ runs twice, against the design screen
// (products/netting/desktop/apps/distill/Main.dc.html served over http, never edited; proto-shim.js gives it the hook
// and the test ids) and against the app (the Vite build under `vite preview`). `pnpm ref`, `pnpm ref:design`,
// `pnpm ref:app`; see SPECS.md.
const appDir = fileURLToPath(new URL("..", import.meta.url));
const preinstalled = "/opt/pw-browsers/chromium";
const target = process.env.REF_TARGET;

const design = {
  command: `node scripts/serve-design.mjs ${DESIGN_PORT}`,
  cwd: appDir,
  url: `http://localhost:${DESIGN_PORT}${DESIGN_PATH}`,
  reuseExistingServer: true,
};
const app = {
  // Serves dist/, which `pnpm ref` builds first.
  command: `pnpm exec vite preview --port ${APP_PORT} --strictPort`,
  cwd: appDir,
  url: `http://localhost:${APP_PORT}`,
  reuseExistingServer: true,
};

export default defineConfig<RefOptions>({
  testDir: "specs",
  outputDir: `${appDir}${OUT_DIR}/test-results`,
  workers: 2,
  reporter: [["list"]],
  use: {
    browserName: "chromium",
    // The design is a fixed 1440 x 900 screen.
    viewport: { width: 1440, height: 900 },
    actionTimeout: 5000,
    trace: "off",
    launchOptions: existsSync(preinstalled) ? { executablePath: preinstalled } : {},
  },
  projects: [
    { name: "design", use: { target: "design", targetUrl: `http://localhost:${DESIGN_PORT}${DESIGN_PATH}` } },
    { name: "app", use: { target: "app", targetUrl: `http://localhost:${APP_PORT}/` } },
  ],
  webServer: target === "design" ? [design] : target === "app" ? [app] : [design, app],
});
