// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "core",
      "install",
      "agent",
      "app",
      "../../packages/netting-api",
      "../../packages/netting-client",
      { test: { name: "root", include: ["test/**/*.test.ts"], environment: "node" } },
    ],
  },
});
