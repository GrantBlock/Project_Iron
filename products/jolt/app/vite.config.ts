import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig({
  plugins: [react()],
  // The design tokens are Collide's, imported read-only (SPEC "Screens and layout"). src/ imports them as
  // "@design-system/styles.css", so no "Collide" path sits in the app's source strings (src/t1-package.test.ts).
  resolve: { alias: { "@design-system": fileURLToPath(new URL("../../collide/design-system", import.meta.url)) } },
  clearScreen: false,
  // The favicon (index.html) is electron/icons/favicon.svg, served at /favicon.svg and copied into dist/.
  publicDir: "electron/icons",
  define: { __JOLT_VERSION__: JSON.stringify(version) },
  server: {
    port: 1420,
    strictPort: true,
    // The design tokens are Collide's, imported read-only from ../../collide/design-system (SPEC "Screens and layout").
    fs: { allow: ["../.."] },
  },
});
