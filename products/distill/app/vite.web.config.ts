// SPDX-License-Identifier: AGPL-3.0-only
import { copyFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig, type Plugin, type ResolvedConfig } from "vite";
import base from "./vite.config";
import { WEB_STATIC_CSP } from "./src/web/csp";

// The web entry (T1): web.html -> src/web/main.tsx, built to dist-web/ by `pnpm build:web` (`--outDir X` builds elsewhere).
// T13 (test/T13-CONTRACT.md): relative asset URLs (`base: "./"`) so the same files run at `/` and at Hoard's `/hoard/distill/`; an
// `index.html` identical to `web.html` (Hoard probes the folder); the library module `mount.js` (mountDistill). The shared main-process
// modules the web platform runs in the page (src/native/ipc.ts, src/sync/) get small stand-ins for `node:path`, `node:os`, `node:crypto`.
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

function indexHtml(): Plugin {
  let cfg: ResolvedConfig;
  return {
    name: "distill-web-index-html",
    configResolved(c) {
      cfg = c;
    },
    // Review r1 should-fix 2: the static Content-Security-Policy of the page Distill owns (src/web/csp.ts); the entry adds the run-time one.
    transformIndexHtml(html) {
      return html.replace(/<head>/i, `<head>\n    <meta http-equiv="Content-Security-Policy" content="${WEB_STATIC_CSP}" />`);
    },
    closeBundle() {
      const out = resolve(cfg.root, cfg.build.outDir);
      copyFileSync(resolve(out, "web.html"), resolve(out, "index.html"));
    },
  };
}

export default mergeConfig(
  base,
  defineConfig({
    base: "./",
    plugins: [indexHtml()],
    resolve: {
      alias: [
        { find: /^node:path$/, replacement: here("./src/web/shims/path.ts") },
        { find: /^node:os$/, replacement: here("./src/web/shims/os.ts") },
        { find: /^node:crypto$/, replacement: here("./src/web/shims/crypto.ts") },
      ],
    },
    define: { "process.pid": "0" },
    build: {
      outDir: "dist-web",
      emptyOutDir: true,
      rollupOptions: {
        input: { web: here("./web.html"), mount: here("./src/web/mount.ts") },
        preserveEntrySignatures: "exports-only",
        output: { entryFileNames: (c) => (c.name === "mount" ? "mount.js" : "assets/[name]-[hash].js") },
      },
    },
  }),
);
