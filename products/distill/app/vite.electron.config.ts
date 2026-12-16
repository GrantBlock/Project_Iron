// SPDX-License-Identifier: AGPL-3.0-only
import { builtinModules } from "node:module";
import { defineConfig } from "vite";

// The main process's TypeScript (T5, ISSUES 21): src/native/ipc.ts with the T3 store, bundled with its dependencies to
// dist-electron/native.cjs, which electron/main.cjs requires. Part of `pnpm build`. T15: also the demo flavour's sample data, test/fakes/index.ts ->
// dist-electron/fakes.cjs (a normal package excludes it, package.json build.files; only electron-builder.demo.cjs keeps it).
export default defineConfig({
  publicDir: false,
  clearScreen: false,
  ssr: { noExternal: true, target: "node" },
  build: {
    ssr: true,
    outDir: "dist-electron",
    emptyOutDir: true,
    target: "node20",
    minify: false,
    rollupOptions: {
      external: ["electron", ...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
      input: { native: "src/native/ipc.ts", fakes: "test/fakes/index.ts" },
      output: { format: "cjs", entryFileNames: "[name].cjs", chunkFileNames: "chunk-[name]-[hash].cjs" },
    },
  },
});
