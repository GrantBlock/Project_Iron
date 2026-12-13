// SPDX-License-Identifier: AGPL-3.0-only
import { builtinModules } from "node:module";
import { defineConfig } from "vite";

// The main process's TypeScript (T5, ISSUES 21): src/native/ipc.ts with the T3 store, bundled with its dependencies to
// dist-electron/native.cjs, which electron/main.cjs requires. Part of `pnpm build`.
export default defineConfig({
  publicDir: false,
  clearScreen: false,
  ssr: { noExternal: true, target: "node" },
  build: {
    ssr: "src/native/ipc.ts",
    outDir: "dist-electron",
    emptyOutDir: true,
    target: "node20",
    minify: false,
    rollupOptions: {
      external: ["electron", ...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
      output: { format: "cjs", entryFileNames: "native.cjs" },
    },
  },
});
