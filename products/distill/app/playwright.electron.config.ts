// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "@playwright/test";

// Electron shell tests: `pnpm e2e:electron` (builds first). The app loads its own build (distill://app/), so no dev
// server. Linux needs a display: `xvfb-run -a pnpm e2e:electron`.
export default defineConfig({
  testDir: "e2e-electron",
  outputDir: "test-results-electron",
  workers: 1,
  use: { trace: "off" },
});
