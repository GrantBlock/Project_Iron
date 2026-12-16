// SPDX-License-Identifier: AGPL-3.0-only
// Build fix (Grant 2026-12-16): Jolt compiles the source of its sibling packages by relative path:
// ../format (@netting/jolt-format: zod, fflate) and ../client (@netting/jolt-client: zod). Their imports resolve
// from their own node_modules, so on a fresh clone `pnpm build` and `pnpm test` fail with
// "Failed to resolve import "zod" from "../format/src/manifest.ts"". This step installs each package from its
// own lockfile when its node_modules are missing; it does nothing otherwise.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const jolt = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The sibling packages Jolt's app compiles, and one package each must have installed. */
export const siblings = [
  { name: "format", dir: join(jolt, "format"), marker: "zod" },
  { name: "client", dir: join(jolt, "client"), marker: "zod" },
];

export function ready(pkg, exists = existsSync) {
  return exists(join(pkg.dir, "node_modules", pkg.marker, "package.json"));
}

/** Installs the siblings that are missing their packages; returns the names it installed. */
export function ensureSiblings({ pkgs = siblings, exists = existsSync, run = spawnSync, log = console.log } = {}) {
  const installed = [];
  for (const pkg of pkgs) {
    if (!exists(join(pkg.dir, "package.json"))) throw new Error(`Jolt's ${pkg.name} package was not found at ${pkg.dir}; Jolt's build needs it.`);
    if (ready(pkg, exists)) continue;
    log(`Jolt build: installing ${pkg.name}'s packages in ${pkg.dir} (pnpm install --frozen-lockfile), once.`);
    const r = run("pnpm", ["install", "--frozen-lockfile"], { cwd: pkg.dir, stdio: "inherit", shell: process.platform === "win32" });
    if (r.status !== 0) throw new Error(`pnpm install in ${pkg.dir} failed (exit ${r.status}); run it there by hand, then build again.`);
    installed.push(pkg.name);
  }
  return installed;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) ensureSiblings();
