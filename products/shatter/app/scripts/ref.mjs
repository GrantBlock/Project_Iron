// The Shatter reference harness (T1): every spec in reference/specs runs against the design screens and the app.
//   pnpm ref            both; builds the app first (vite build)
//   pnpm ref:screens    the design screens only; no build, no server
//   pnpm ref:app        the app only
// Anything after that goes to Playwright, e.g. `pnpm ref:screens panel` or `pnpm ref -g "header"`.
// The screens are served unchanged; their missing support.js is answered with reference/screens-support.js (fixture.ts).
import { spawnSync } from "node:child_process";

const argv = process.argv.slice(2);
const target = argv[0] === "screens" || argv[0] === "app" ? argv.shift() : null;
const run = (args, env = {}) =>
  spawnSync("pnpm", ["exec", ...args], { stdio: "inherit", shell: process.platform === "win32", env: { ...process.env, ...env } }).status ?? 1;

if (target !== "screens") {
  const built = run(["vite", "build"]);
  if (built !== 0) process.exit(built);
}
const project = target ? [`--project=${target}`] : [];
process.exit(run(["playwright", "test", "-c", "reference/playwright.config.ts", ...project, ...argv], { REF_TARGET: target ?? "all" }));
