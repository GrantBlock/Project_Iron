// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// B12 (A13, A11 second half): `pnpm shots` saves screenshots of every view at 1440x1000 and the prototype board into
// products/burst/reports/B12/, and times 12 Month steps with 500 seeded runs. Same fake + dev server as `pnpm e2e`.
// Not an acceptance test: there is no `pnpm ref` harness yet (ISSUES row 23).
export default defineConfig({ ...base, testDir: "shots", outputDir: "test-results-shots" });
