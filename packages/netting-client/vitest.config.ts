// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The packages sit outside products/netting (the workspace root): let Vite serve the repo root.
  server: { fs: { allow: ["../.."] } },
  test: { name: "netting-client", include: ["test/**/*.test.ts"], environment: "node" },
});
