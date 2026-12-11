import { builtinModules } from "node:module";
import { defineConfig } from "vite";

// Main-process bundle: src/native -> dist-electron/native.cjs, loaded by electron/main.cjs.
// `pnpm build:electron`; `pnpm build` runs it too. Electron and Node's modules stay external, so the packaged app
// needs no node_modules.
export default defineConfig({
  clearScreen: false,
  publicDir: false,
  build: {
    outDir: "dist-electron",
    emptyOutDir: true,
    minify: false,
    target: "node20",
    lib: {
      entry: { native: "src/native/index.ts" },
      formats: ["cjs"],
      fileName: (_format, name) => `${name}.cjs`,
    },
    rollupOptions: {
      external: ["electron", ...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
    },
  },
});
