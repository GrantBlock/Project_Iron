// SPDX-License-Identifier: AGPL-3.0-only
// The reference harness (T1, as Collide's/Jolt's scripts/ref.mjs): every spec in reference/specs runs against the
// design screen first, then the app.
//   pnpm ref           both; builds the app first (vite build)
//   pnpm ref:design    the design only; no build
//   pnpm ref:app       the app only
import { spawnSync } from "node:child_process";

const argv = process.argv.slice(2);
const target = argv[0] === "design" || argv[0] === "app" ? argv.shift() : null;
const run = (args, env = {}) => spawnSync("pnpm", ["exec", ...args], { stdio: "inherit", env: { ...process.env, ...env } }).status ?? 1;
const ref = (project) => run(["playwright", "test", "-c", "reference/playwright.config.ts", `--project=${project}`, ...argv], { REF_TARGET: project });

if (target !== "app") {
  const d = ref("design");
  if (d !== 0 || target === "design") process.exit(d);
}
const built = run(["vite", "build"]);
if (built !== 0) process.exit(built);
process.exit(ref("app"));
