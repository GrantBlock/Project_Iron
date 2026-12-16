import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "dist-electron", "release", "node_modules", "reference-out", "test-results", "playwright-report"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: { Buffer: "readonly", URL: "readonly", console: "readonly", process: "readonly" } },
  },
  {
    // The reference harness's shim: a plain browser script injected into the prototype before its own scripts.
    files: ["reference/proto-shim.js", "reference/proto-shim-t8.js", "reference/proto-shim-r26.js"],
    languageOptions: {
      sourceType: "script",
      globals: { window: "readonly", document: "readonly", getComputedStyle: "readonly", MutationObserver: "readonly" },
    },
  },
  {
    // Electron main and preload: plain CommonJS run by Electron, not bundled by Vite.
    files: ["electron/**/*.cjs", "electron-builder.demo.cjs"],
    languageOptions: {
      sourceType: "commonjs",
      globals: {
        require: "readonly",
        __dirname: "readonly",
        process: "readonly",
        Buffer: "readonly",
        URL: "readonly",
        Response: "readonly",
        module: "writable",
      },
    },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
);
