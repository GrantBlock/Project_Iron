// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: { name: "app", include: ["test/**/*.test.{ts,tsx}"], environment: "node" },
});
