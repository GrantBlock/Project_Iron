// SPDX-License-Identifier: AGPL-3.0-only
// T10 (ISSUES 26): the demo flavour, `pnpm dist:offline:demo` only. The same build as package.json "build" with two
// differences: the fake Netting core and Agent (dist-electron/fakes.cjs) stay in the package, and the packaged
// package.json gets `joltDemo: true`. The app starts the fakes only when launched with --jolt-demo or JOLT_DEMO=1
// (src/native/demo.ts) and then shows the "Demo data" badge. `pnpm dist` and `pnpm dist:offline` never use this file,
// so their packages have no fakes. T12: productName "Jolt Demo", appId com.blockconcepts.jolt.demo. Installer: release/Jolt-Setup-<version>-offline-demo.exe.
// Build fix (Grant 2026-12-16): also a portable release/Jolt-Demo-<version>-portable.exe, and "Jolt Demo.cmd" (build/), which
// starts the demo with --jolt-demo: shipped in the installed app folder (extraFiles) and copied beside the portable exe.
"use strict";

const { copyFileSync } = require("node:fs");
const { join } = require("node:path");

const pkg = require("./package.json");

const FAKES_EXCLUSION = "!dist-electron/fakes.cjs";
const DEMO_CMD = "Jolt Demo.cmd";

module.exports = {
  ...pkg.build,
  // T12 (ISSUES 26): its own app id and product name, so it installs beside the real app and keeps its own user-data
  // folder (%APPDATA%/Jolt Demo/, src/native/demo.ts userDataName).
  appId: "com.blockconcepts.jolt.demo",
  productName: "Jolt Demo",
  files: pkg.build.files.filter((f) => f !== FAKES_EXCLUSION),
  extraMetadata: { joltDemo: true },
  nsis: { ...pkg.build.nsis, artifactName: "Jolt-Setup-${version}-offline-demo.exe" },
  portable: { ...pkg.build.portable, artifactName: "Jolt-Demo-${version}-portable.exe" },
  // The launcher in the installed app folder, beside "Jolt Demo.exe".
  extraFiles: [{ from: "build", to: ".", filter: [DEMO_CMD] }],
  // The launcher beside the portable exe in release/.
  afterAllArtifactBuild: (result) => {
    const target = join(result.outDir, DEMO_CMD);
    copyFileSync(join(__dirname, "build", DEMO_CMD), target);
    return [target];
  },
};
