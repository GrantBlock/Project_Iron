// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { name: "agent", include: ["test/**/*.test.ts"], environment: "node" },
});
