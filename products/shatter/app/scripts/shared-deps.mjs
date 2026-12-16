// SPDX-License-Identifier: AGPL-3.0-only
// Build fix (Grant 2026-12-16): Shatter compiles part of Collide's source (the `@collide` alias to
// products/collide/app/src, e.g. src/ds/icons.ts), and that source imports Collide's own packages (lucide-static, …).
// On a fresh clone they are missing, and `pnpm build` fails with "failed to resolve import lucide-static/…".
// This step installs Collide's packages from its lockfile when they are missing; it does nothing otherwise.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const collideApp = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "collide", "app");

/** True when Collide's packages that Shatter's build needs are installed. */
export function collideReady(dir = collideApp, exists = existsSync) {
  return exists(join(dir, "node_modules", "lucide-static", "package.json"));
}

export function ensureCollide({ dir = collideApp, exists = existsSync, run = spawnSync, log = console.log } = {}) {
  if (!exists(join(dir, "package.json"))) throw new Error(`Collide's app was not found at ${dir}; Shatter's build needs products/collide/app.`);
  if (collideReady(dir, exists)) return false;
  log(`Shatter build: installing Collide's packages in ${dir} (pnpm install --frozen-lockfile), once.`);
  const r = run("pnpm", ["install", "--frozen-lockfile"], { cwd: dir, stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) throw new Error(`pnpm install in ${dir} failed (exit ${r.status}); run it there by hand, then build again.`);
  return true;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) ensureCollide();
