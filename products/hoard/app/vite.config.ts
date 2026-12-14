import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { aliases } from "./aliases";

// Served by Netting at https://[netting-host]/hoard/; in e2e by the fake (fake/server.mjs) at localhost:4318/hoard/.
const BASE = "/hoard/";
const FAKE = `http://localhost:${process.env.HOARD_FAKE_PORT ?? 4318}`;

const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listFiles(join(dir, e.name)) : [join(dir, e.name)]));

/** Builds dist/sw.js from sw/sw.js with the precache list (every build output and public file) and a content-hashed
 *  cache name. Hand-written instead of a PWA plugin (PLAN: no plugin unless needed). Build only: no worker in dev. */
function serviceWorker(): Plugin {
  let publicDir = "";
  return {
    name: "hoard-service-worker",
    apply: "build",
    enforce: "post",
    configResolved(c) {
      publicDir = c.publicDir;
    },
    generateBundle(_options, bundle) {
      const hash = createHash("sha256");
      const built = Object.values(bundle).map((f) => {
        hash.update(f.fileName).update(f.type === "chunk" ? f.code : f.source);
        return f.fileName;
      });
      const pub = listFiles(publicDir).map((f) => {
        hash.update(readFileSync(f));
        return relative(publicDir, f).split(sep).join("/");
      });
      const files = [...new Set([...built, ...pub])].filter((f) => f !== "index.html" && !f.endsWith(".map")).sort();
      const precache = ["./", ...files];
      const template = readFileSync(fileURLToPath(new URL("sw/sw.js", import.meta.url)), "utf8");
      const source = template
        .replace("__HOARD_CACHE__", `hoard-shell-${hash.digest("hex").slice(0, 12)}`)
        .replace("/* __HOARD_PRECACHE__ */ []", JSON.stringify(precache));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

export default defineConfig({
  base: BASE,
  plugins: [react(), serviceWorker()],
  // @hoard/netting-api, @hoard/netting-client (../packages, ISSUES 2) and zod from app/node_modules (TEST-CONTRACT H2).
  resolve: { alias: aliases },
  build: { target: "es2022", sourcemap: false },
  // `pnpm dev`: run `pnpm fake` alongside; API and test-control calls go to it, so the page still talks only to one origin.
  server: { port: 5174, strictPort: true, proxy: { "/api": FAKE, "/__fake": FAKE }, fs: { allow: [".", "../packages"] } },
  preview: { port: 4174, strictPort: true },
});
