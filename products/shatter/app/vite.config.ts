import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // The favicon (index.html) is electron/icons/favicon.svg, served at /favicon.svg and copied into dist/.
  publicDir: "electron/icons",
  define: { __SHATTER_VERSION__: JSON.stringify(version) },
  // T2: pre-bundle the session model's dependencies at start, so the dev server never reloads the page mid-test
  // when it first meets them (T8: and noVNC, loaded when the first VNC view opens).
  optimizeDeps: { include: ["fflate", "zod", "@novnc/novnc"] },
  server: {
    port: 1420,
    strictPort: true,
    // The design tokens are Collide's, imported read-only from ../../collide/design-system (SPEC.md).
    fs: { allow: ["../.."] },
  },
});
