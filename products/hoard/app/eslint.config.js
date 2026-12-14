import js from "@eslint/js";
import tseslint from "typescript-eslint";

const nodeGlobals = { process: "readonly", console: "readonly", URL: "readonly", Buffer: "readonly", setTimeout: "readonly" };

export default tseslint.config(
  { ignores: ["dist", "node_modules", "test-results", "playwright-report"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // The fake Netting server: plain Node ES modules, not bundled.
    files: ["fake/**/*.mjs"],
    languageOptions: { globals: nodeGlobals },
  },
  {
    // The service worker template (sw/sw.js): a classic worker script; vite.config.ts fills in the precache list.
    files: ["sw/**/*.js"],
    languageOptions: {
      sourceType: "script",
      globals: { self: "readonly", caches: "readonly", fetch: "readonly", URL: "readonly", Response: "readonly" },
    },
  },
);
