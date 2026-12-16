import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  define: { __SHATTER_VERSION__: JSON.stringify("0.0.0-test") },
  // T8b (Lydia, test harness): packages/frag (repo root, no node_modules of its own) imports react and the testing library: resolve them from this app (one copy), as Collide's vitest.config.ts does.
  // S2: Collide's source through the `@collide/*` alias (read only); its packages from this app.
  resolve: {
    alias: { "@collide": fileURLToPath(new URL("../../collide/app/src", import.meta.url)) },
    dedupe: ["react", "react-dom", "@testing-library/react", "konva", "react-konva", "@codemirror/commands", "@codemirror/lang-markdown", "@codemirror/language", "@codemirror/state", "@codemirror/view", "markdown-it", "pdf-lib", "fflate", "zod"],
  },
  server: { fs: { allow: ["../../.."] } },
  test: {
    css: false,
    // S2 (ISSUES row for Lydia): src/collide/pinned.test.ts reads Collide's package.json through `new URL(..., import.meta.url)`,
    // which the browser (jsdom) transform rewrites to an http URL; it runs in Node, as the other file-reading tests do with
    // their `@vitest-environment node` line. Every other test file is unchanged (jsdom unless it says otherwise).
    projects: [
      { extends: true, test: { name: "app", environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"], exclude: ["**/node_modules/**", "src/collide/pinned.test.ts"] } },
      { extends: true, test: { name: "pin", environment: "node", include: ["src/collide/pinned.test.ts"] } },
    ],
  },
});
