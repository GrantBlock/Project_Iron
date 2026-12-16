// SPDX-License-Identifier: AGPL-3.0-only
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "dist-web", "dist-web-t13", "dist-web-t16", "dist-electron", "release", "release-demo", "node_modules", "reference-out", "test-results", "test-results-electron", "playwright-report"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: { process: "readonly", console: "readonly", URL: "readonly" } },
  },
  {
    // The reference harness's shim: a plain browser script injected into the design screen before its own scripts.
    files: ["reference/proto-shim.js"],
    languageOptions: {
      sourceType: "script",
      globals: { window: "readonly", document: "readonly", getComputedStyle: "readonly", MutationObserver: "readonly", setTimeout: "readonly" },
    },
  },
  {
    // Electron main and preload: plain CommonJS run by Electron, not bundled by Vite.
    files: ["electron/**/*.cjs"],
    languageOptions: {
      sourceType: "commonjs",
      globals: { require: "readonly", __dirname: "readonly", process: "readonly", URL: "readonly", Response: "readonly", globalThis: "writable" },
    },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
);
