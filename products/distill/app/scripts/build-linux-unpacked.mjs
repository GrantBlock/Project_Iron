// SPDX-License-Identifier: AGPL-3.0-only
// T15 (ISSUES 107): `pnpm build:linux-smoke` builds the two Linux unpacked folders the packaged smoke tests start (e2e-electron/t15-packaged.spec.ts):
// release/linux-unpacked (the normal package, `pnpm dist:linux-dir`) and release-demo/linux-unpacked (the demo flavour, `pnpm dist:linux-dir:demo`).
// Linux only: nothing here builds for Windows.
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("..", import.meta.url));
for (const script of ["dist:linux-dir", "dist:linux-dir:demo"]) {
  console.log(`\n> pnpm ${script}`);
  execSync(`pnpm ${script}`, { cwd, stdio: "inherit" });
}
