import { builtinModules } from "node:module";
import { defineConfig } from "vite";

// Main-process bundle: src/native -> dist-electron/native.cjs, loaded by electron/main.cjs.
// T2: also test/fakes -> dist-electron/fakes.cjs (the fake core and Agent), required by main.cjs only unpackaged with
// JOLT_FAKES=1 and left out of the packaged app (package.json build.files). Code both use (zod, src/contract) goes in a
// shared chunk beside them.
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
      entry: { native: "src/native/index.ts", fakes: "test/fakes/index.ts" },
      formats: ["cjs"],
      fileName: (_format, name) => `${name}.cjs`,
    },
    rollupOptions: {
      output: { chunkFileNames: "[name].cjs" },
      external: ["electron", ...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
    },
  },
});
