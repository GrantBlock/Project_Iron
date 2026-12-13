// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// The desktop build (index.html -> dist/, loaded by electron/main.cjs). The web entry (web.html -> dist-web/) is
// vite.web.config.ts; the dev server serves both.
export default defineConfig({
  plugins: [react()],
  // The design tokens are Collide's, imported read-only. src/ imports them as "@design-system/styles.css", so no
  // "Collide" path sits in the app's source strings (src/t1-package.test.ts).
  resolve: { alias: { "@design-system": fileURLToPath(new URL("../../collide/design-system", import.meta.url)) } },
  clearScreen: false,
  // The favicon (index.html) is electron/icons/favicon.svg, served at /favicon.svg and copied into dist/.
  publicDir: "electron/icons",
  server: {
    port: 1420,
    strictPort: true,
    fs: { allow: ["../.."] },
  },
  preview: { port: 4173, strictPort: true },
});
