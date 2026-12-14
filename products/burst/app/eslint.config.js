// SPDX-License-Identifier: AGPL-3.0-only
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "dist-electron", "release", "node_modules", "test-results", "test-results-electron", "test-results-shots", "playwright-report"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Electron main and preload: plain CommonJS run by Electron, not bundled by Vite.
    files: ["electron/**/*.cjs"],
    languageOptions: {
      sourceType: "commonjs",
      globals: { require: "readonly", __dirname: "readonly", process: "readonly", URL: "readonly", Response: "readonly" },
    },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    // B11 hook script and build checks (scripts/): plain Node ESM, no bundler (linted from products/burst, see the "lint" script).
    files: ["hooks/**/*.mjs", "scripts/**/*.mjs"],
    languageOptions: {
      sourceType: "module",
      globals: { process: "readonly", fetch: "readonly", AbortSignal: "readonly", setTimeout: "readonly", URL: "readonly", console: "readonly" },
    },
  },
  {
    // Acceptance tests (Lydia's, never edited by the Coder) type loose fixture objects as `any`.
    files: ["**/*.test.{ts,tsx}", "e2e/**/*.ts", "e2e-electron/**/*.ts", "shots/**/*.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
);
