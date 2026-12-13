import { defineConfig } from "@playwright/test";

// Electron shell tests: `pnpm e2e:electron` (builds first). The app loads its own build (jolt://app/), so no dev server.
// Separate from `pnpm e2e` (browser, playwright.config.ts). Linux needs a display: `xvfb-run -a pnpm e2e:electron`.
export default defineConfig({
  testDir: "e2e-electron",
  workers: 1,
  use: { trace: "off" },
});
