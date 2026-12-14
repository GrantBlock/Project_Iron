import js from "@eslint/js";
import tseslint from "typescript-eslint";

const nodeGlobals = { process: "readonly", console: "readonly", URL: "readonly", Buffer: "readonly", setTimeout: "readonly" };

export default tseslint.config(
  { ignores: ["dist", "node_modules", "test-results", "playwright-report"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // The contract packages (products/hoard/packages, linted by `pnpm lint` from the parent folder) run in the
    // browser and in Node: no DOM globals (TEST-CONTRACT H2). Patterns start with ** so they match from either base.
    files: ["**/packages/*/src/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        ...["window", "document", "localStorage", "sessionStorage", "indexedDB", "navigator", "location", "self", "EventSource"].map(
          (name) => ({ name, message: "netting packages have no DOM: take it as an option instead." }),
        ),
      ],
    },
  },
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
