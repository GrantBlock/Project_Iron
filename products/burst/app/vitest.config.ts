// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";

// Vite's client-side asset plugin rewrites `new URL("./file", import.meta.url)` into a dev-server http URL in the jsdom
// environment, so a test that reads a file beside it (src/b01-package.test.ts: package.json, the icons) would get "The URL
// must be of scheme file". The tests run in Node, where the plain file: URL is right: in test files only, each `new URL(`
// becomes `new globalThis.URL(` (the same constructor, which the asset plugin does not match). As in the Distill app.
const plainImportMetaUrl: Plugin = {
  name: "burst-test:plain-import-meta-url",
  enforce: "pre",
  transform(code, id) {
    if (!/\.test\.tsx?$/.test(id) || !code.includes("import.meta.url")) return null;
    return { code: code.replace(/\bnew\s+URL\s*\(/g, "new globalThis.URL("), map: null };
  },
};

export default defineConfig({
  plugins: [react(), plainImportMetaUrl],
  // B11: the hook's tests live beside the hook in ../hooks (outside this folder).
  server: { fs: { allow: [".."] } },
  test: {
    css: false,
    // Fake-server tests run in Node (B08): under jsdom, Node's WebSocket (undici) rejects jsdom's Event class.
    projects: [
      { extends: true, test: { name: "app", environment: "jsdom", include: ["src/**/*.test.{ts,tsx}", "test/**/*.test.ts", "../hooks/**/*.test.ts"] } },
      { extends: true, test: { name: "fake", environment: "node", include: ["fake/**/*.test.ts"] } },
    ],
  },
});
