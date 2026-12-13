// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig, mergeConfig } from "vite";
import base from "./vite.config";

// The web entry (T1): web.html -> src/web/main.tsx, built to dist-web/ by `pnpm build:web`.
export default mergeConfig(
  base,
  defineConfig({
    build: {
      outDir: "dist-web",
      emptyOutDir: true,
      rollupOptions: { input: { web: fileURLToPathSafe("web.html") } },
    },
  }),
);

function fileURLToPathSafe(name: string): string {
  return new URL(`./${name}`, import.meta.url).pathname;
}
