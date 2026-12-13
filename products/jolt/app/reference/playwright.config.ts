// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { APP_PORT, OUT_DIR, type RefOptions } from "./targets";
import { REF_APP_QUERY } from "./targets-t3";

// The reference harness (T1, Collide's reference/playwright.config.ts): every spec in specs/ runs twice, against the
// prototype (file://…/products/jolt/design/prototype/index.html, never edited; proto-shim.js gives it the hook and the
// test ids) and against the app (the Vite build under `vite preview`, in Chromium).
// Run it with `pnpm ref` (both), `pnpm ref:prototype` or `pnpm ref:app`; see SPECS.md.
const appDir = fileURLToPath(new URL("..", import.meta.url));
const prototype = pathToFileURL(fileURLToPath(new URL("../../design/prototype/index.html", import.meta.url))).href;
const out = `${appDir}${OUT_DIR}`;
const preinstalled = "/opt/pw-browsers/chromium";
// `pnpm ref:prototype` needs no app build and no server.
const prototypeOnly = process.env.REF_TARGET === "prototype";

// Known difference of the prototype (../../ISSUES.md row 5): it is not Aura Lichen, so the spec "the default theme is Aura
// with the flame accent" fails on the prototype project until Grant answers. Every spec runs on both projects; none is skipped.

export default defineConfig<RefOptions>({
  testDir: "specs",
  // T3: the fake core and Agent the app project reads Shared from (global-setup.ts).
  globalSetup: "./global-setup.ts",
  outputDir: `${out}/test-results`,
  // A slow machine must not turn a correct spec into a failing one.
  workers: 2,
  reporter: [["list"]],
  use: {
    browserName: "chromium",
    // The prototype's Clipboard hides below 1100 px (SPECS.md); 1440 x 860 as Collide's harness.
    viewport: { width: 1440, height: 860 },
    // A step that cannot be done fails in seconds, not at the test timeout.
    actionTimeout: 5000,
    trace: "off",
    launchOptions: existsSync(preinstalled) ? { executablePath: preinstalled } : {},
  },
  projects: [
    { name: "prototype", use: { target: "prototype", targetUrl: prototype } },
    { name: "app", use: { target: "app", targetUrl: `http://localhost:${APP_PORT}/${REF_APP_QUERY}` } },
  ],
  webServer: prototypeOnly
    ? undefined
    : {
        // Serves dist/, which `pnpm ref` builds first.
        command: `pnpm exec vite preview --port ${APP_PORT} --strictPort`,
        cwd: appDir,
        url: `http://localhost:${APP_PORT}`,
        reuseExistingServer: true,
      },
});
