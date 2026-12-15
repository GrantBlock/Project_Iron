// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig, type Plugin, type ResolvedConfig } from "vite";
import { cpSync, createReadStream, existsSync, statSync } from "node:fs";
import { join, normalize, resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// The desktop build (index.html -> dist/, loaded by electron/main.cjs). The web entry (web.html -> dist-web/) is
// vite.web.config.ts; the dev server serves both.
// T12: Excalidraw's fonts are served by the app itself (`window.EXCALIDRAW_ASSET_PATH` = "<app>/excalidraw-assets/"), never from a
// CDN: the dev server serves them from the package, a build copies them into its output folder.
const EXCALIDRAW_DIST = fileURLToPath(new URL("./node_modules/@excalidraw/excalidraw/dist/prod/", import.meta.url));
const CDN_HOSTS = ["esm.sh", "unpkg.com", "cdn.jsdelivr.net", "cdnjs.cloudflare.com"];
function excalidrawAssets(): Plugin {
  let cfg: ResolvedConfig;
  return {
    name: "distill-excalidraw-assets",
    configResolved(c) {
      cfg = c;
    },
    configureServer(server) {
      server.middlewares.use("/excalidraw-assets/", (req, res, next) => {
        const rel = normalize(decodeURIComponent((req.url ?? "").split("?")[0]!)).replace(/^([/\\])+/, "");
        const file = resolve(EXCALIDRAW_DIST, rel);
        if (!rel.startsWith("fonts") || !file.startsWith(EXCALIDRAW_DIST) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader("Content-Type", file.endsWith(".woff2") ? "font/woff2" : "application/octet-stream");
        createReadStream(file).pipe(res);
      });
    },
    // Excalidraw adds its CDN after the app's own path as a fallback for every font: a build points that fallback at the app too,
    // so no font request can ever leave the app (the desktop CSP would refuse it and log an error).
    transform(code, id) {
      if (!id.includes("@excalidraw")) return null;
      const out = code.replace(/"ASSETS_FALLBACK_URL",`https:\/\/esm\.sh\/.*?\/dist\/prod\/`/g, '"ASSETS_FALLBACK_URL",new URL("excalidraw-assets/",document.baseURI).href');
      // Review r1 should-fix 1: a package whose code has another shape must not reopen a CDN silently; the build stops and names the host.
      for (const host of CDN_HOSTS) {
        if (out.includes(host)) throw new Error(`distill-excalidraw-assets: ${host} is still in ${id} after the rewrite; Excalidraw would load from that CDN. Update the rewrite in vite.config.ts.`);
      }
      return out === code ? null : { code: out, map: null };
    },
    closeBundle() {
      if (cfg?.command !== "build") return;
      cpSync(join(EXCALIDRAW_DIST, "fonts"), resolve(cfg.root, cfg.build.outDir, "excalidraw-assets", "fonts"), { recursive: true });
    },
  };
}

export default defineConfig({
  plugins: [react(), excalidrawAssets()],
  // The design tokens are Collide's, imported read-only. src/ imports them as "@design-system/styles.css", so no
  // "Collide" path sits in the app's source strings (src/t1-package.test.ts).
  resolve: { alias: { "@design-system": fileURLToPath(new URL("../../collide/design-system", import.meta.url)) } },
  clearScreen: false,
  // The favicon (index.html) is electron/icons/favicon.svg, served at /favicon.svg and copied into dist/.
  publicDir: "electron/icons",
  // T12: Excalidraw is pre-bundled when the dev server starts, so its first canvas never makes the dev server reload the page.
  optimizeDeps: { include: ["@excalidraw/excalidraw", "lz-string"] },
  server: {
    port: 1420,
    strictPort: true,
    fs: { allow: ["../.."] },
  },
  preview: { port: 4173, strictPort: true },
});
