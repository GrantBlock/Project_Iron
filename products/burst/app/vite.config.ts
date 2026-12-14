// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// The desktop build (index.html -> dist/, loaded by electron/main.cjs from burst://app/); the dev server on 1420 serves
// it to the browser e2e (`pnpm e2e`).
export default defineConfig({
  plugins: [react()],
  // The design tokens of the shared design system, imported read-only through the "@design-system" alias, so no
  // other product's path sits in the app's source strings (src/b01-package.test.ts).
  resolve: { alias: { "@design-system": fileURLToPath(new URL("../../collide/design-system", import.meta.url)) } },
  clearScreen: false,
  // public/favicon.svg (a byte copy of electron/icons/favicon.svg) is served at /favicon.svg and copied into dist/.
  base: "./",
  server: {
    port: 1420,
    strictPort: true,
    fs: { allow: ["../.."] },
  },
  preview: { port: 4173, strictPort: true },
});
