import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // The favicon (index.html) is electron/icons/favicon.svg, served at /favicon.svg and copied into dist/.
  publicDir: "electron/icons",
  define: { __FRAG_VERSION__: JSON.stringify(version) },
  server: {
    port: 1420,
    strictPort: true,
    // The design tokens are Collide's, imported read-only from ../../collide/design-system (SPEC.md); T6: packages/scope
    // at the repo root is imported relatively from src/ (app/CLAUDE.md).
    fs: { allow: ["../..", "../../../packages"] },
  },
});
