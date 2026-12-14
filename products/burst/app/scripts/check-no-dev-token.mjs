// SPDX-License-Identifier: AGPL-3.0-only
// B04 review r1: the fake's dev token must never ship. Fails when the literal is in dist/ or dist-electron/.
// Run by `pnpm build` (last step) and `pnpm check:no-dev-token`.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const NEEDLE = ["test", "token"].join("-"); // split so this file never matches itself
const dirs = ["dist", "dist-electron"];
const hits = [];
let scanned = 0;
function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else {
      scanned++;
      if (readFileSync(p).includes(NEEDLE)) hits.push(p);
    }
  }
}
for (const d of dirs) {
  if (!existsSync(d)) {
    console.error(`check-no-dev-token: ${d}/ is missing; run the build first`);
    process.exit(1);
  }
  walk(d);
}
if (hits.length) {
  console.error(`check-no-dev-token: dev token found in packaged output:\n  ${hits.join("\n  ")}`);
  process.exit(1);
}
console.log(`check-no-dev-token: ok (${scanned} files in ${dirs.join(", ")})`);
