import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // The favicon (index.html) is electron/icons/favicon.svg, served at /favicon.svg and copied into dist/.
  publicDir: "electron/icons",
  define: { __SHATTER_VERSION__: JSON.stringify(version) },
  // T8b: packages/frag (repo root, no node_modules of its own) imports react: resolve it from this app (one copy).
  // S2: Collide's editor is mounted from Collide's source, read only, through the `@collide/*` alias (as Collide imports
  // packages/frag). Its packages (Collide's own list, devDependencies here: Vite bundles them) resolve from this app, one copy.
  resolve: {
    alias: { "@collide": fileURLToPath(new URL("../../collide/app/src", import.meta.url)) },
    dedupe: ["react", "react-dom", "konva", "react-konva", "@codemirror/commands", "@codemirror/lang-markdown", "@codemirror/language", "@codemirror/state", "@codemirror/view", "markdown-it", "pdf-lib", "fflate", "zod"],
  },
  // T2: pre-bundle the session model's dependencies at start, so the dev server never reloads the page mid-test
  // when it first meets them (T8: and noVNC, loaded when the first VNC view opens).
  // S2: and the Collide tab's packages, loaded when the first Collide tab opens.
  optimizeDeps: {
    include: [
      "fflate",
      "zod",
      "@novnc/novnc",
      "konva",
      "konva/lib/shapes/Rect",
      "konva/lib/shapes/Image",
      "react-konva",
      "@codemirror/commands",
      "@codemirror/lang-markdown",
      "@codemirror/language",
      "@codemirror/state",
      "@codemirror/view",
      "markdown-it",
      "pdf-lib",
    ],
  },
  server: {
    port: 1420,
    strictPort: true,
    // The design tokens are Collide's, imported read-only from ../../collide/design-system (SPEC.md).
    // T8b: also packages/frag (repo root); the Frag packs it bundles are in ../../frag/packs.
    fs: { allow: ["../..", "../../../packages"] },
  },
});
