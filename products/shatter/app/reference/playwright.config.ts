import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { APP_PORT, VIEWPORT, type RefOptions } from "./fixture";

// The Shatter reference harness (T1): every spec in specs/ runs twice,
// against the design screens (project "screens": ../../design/screens/*.dc.html with reference/screens-support.js
// in place of the design tool's missing support.js) and against the app (project "app": the Vite build under `vite preview`).
// Run it with `pnpm ref` (both), `pnpm ref:screens` or `pnpm ref:app` (scripts/ref.mjs).
const appDir = fileURLToPath(new URL("..", import.meta.url));
const preinstalled = "/opt/pw-browsers/chromium";
// `pnpm ref:screens` needs no app build and no server.
const screensOnly = process.env.REF_TARGET === "screens";

export default defineConfig<RefOptions>({
  testDir: "specs",
  outputDir: `${appDir}reference-out/test-results`,
  workers: 2,
  reporter: [["list"]],
  use: {
    browserName: "chromium",
    viewport: VIEWPORT,
    actionTimeout: 5000,
    trace: "off",
    launchOptions: existsSync(preinstalled) ? { executablePath: preinstalled } : {},
  },
  projects: [
    { name: "screens", use: { target: "screens", targetUrl: "" } },
    { name: "app", use: { target: "app", targetUrl: `http://localhost:${APP_PORT}/` } },
  ],
  webServer: screensOnly
    ? undefined
    : {
        // Serves dist/, which `pnpm ref` builds first.
        command: `pnpm exec vite preview --port ${APP_PORT} --strictPort`,
        cwd: appDir,
        url: `http://localhost:${APP_PORT}`,
        reuseExistingServer: true,
      },
});
