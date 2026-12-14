import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";

// Vite's client-side asset plugin rewrites `new URL("./file", import.meta.url)` into a dev-server http URL in the jsdom
// environment, so a test that reads a file beside it (src/t1-package.test.ts: package.json, the icons) would get "The URL
// must be of scheme file". The tests run in Node, where the plain file: URL is right: in test files only, each `new URL(`
// becomes `new globalThis.URL(` (the same constructor, which the asset plugin does not match). As Frag's vitest.config.ts.
const plainImportMetaUrl: Plugin = {
  name: "jolt-test:plain-import-meta-url",
  enforce: "pre",
  transform(code, id) {
    if (!/\.test\.tsx?$/.test(id) || !code.includes("import.meta.url")) return null;
    return { code: code.replace(/\bnew\s+URL\s*\(/g, "new globalThis.URL("), map: null };
  },
};

export default defineConfig({
  plugins: [react(), plainImportMetaUrl],
  define: { __JOLT_VERSION__: JSON.stringify("0.0.0-test") },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}", "test/**/*.test.ts"],
    css: false,
  },
});
