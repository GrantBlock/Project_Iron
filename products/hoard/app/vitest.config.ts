import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { aliases } from "./aliases";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: aliases },
  test: {
    environment: "jsdom",
    // H2: the package tests run from the app's `pnpm test`. They declare `// @vitest-environment node`.
    include: [
      "src/**/*.test.{ts,tsx}",
      "test/**/*.test.{ts,tsx}",
      "../packages/*/test/**/*.test.ts",
    ],
    css: false,
  },
});
