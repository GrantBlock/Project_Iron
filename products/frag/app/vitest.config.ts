import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";

// T8a (Hrongar, harness fix): Vite's client-side asset plugin rewrites `new URL("./file", import.meta.url)` into a dev-server
// http URL in the jsdom environment, so a test that reads a file beside it (packages/frag/index.test.ts: package.json) got
// "The URL must be of scheme file". The tests run in Node, where the plain file: URL is right: in test files only, each
// `new URL(` becomes `new globalThis.URL(` (the same constructor, which the asset plugin does not match). Nothing else changes.
const plainImportMetaUrl: Plugin = {
  name: "frag-test:plain-import-meta-url",
  enforce: "pre",
  transform(code, id) {
    if (!/\.test\.tsx?$/.test(id) || !code.includes("import.meta.url")) return null;
    return { code: code.replace(/\bnew\s+URL\s*\(/g, "new globalThis.URL("), map: null };
  },
};

export default defineConfig({
  plugins: [react(), plainImportMetaUrl],
  define: { __FRAG_VERSION__: JSON.stringify("0.0.0-test") },
  // T8a: packages/frag (outside this folder) imports react and the testing library: resolve them from this app (one copy).
  resolve: { dedupe: ["react", "react-dom", "@testing-library/react"] },
  server: { fs: { allow: ["../../.."] } },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}", "../../../packages/scope/**/*.test.ts", "../../../packages/frag/**/*.test.{ts,tsx}"],
    css: false,
  },
});
