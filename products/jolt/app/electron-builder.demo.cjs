// SPDX-License-Identifier: AGPL-3.0-only
// T10 (ISSUES 26): the demo flavour, `pnpm dist:offline:demo` only. The same build as package.json "build" with two
// differences: the fake Netting core and Agent (dist-electron/fakes.cjs) stay in the package, and the packaged
// package.json gets `joltDemo: true`. The app starts the fakes only when launched with --jolt-demo or JOLT_DEMO=1
// (src/native/demo.ts) and then shows the "Demo data" badge. `pnpm dist` and `pnpm dist:offline` never use this file,
// so their packages have no fakes. T12: productName "Jolt Demo", appId com.blockconcepts.jolt.demo. Installer: release/Jolt-Setup-<version>-offline-demo.exe.
"use strict";

const pkg = require("./package.json");

const FAKES_EXCLUSION = "!dist-electron/fakes.cjs";

module.exports = {
  ...pkg.build,
  // T12 (ISSUES 26): its own app id and product name, so it installs beside the real app and keeps its own user-data
  // folder (%APPDATA%/Jolt Demo/, src/native/demo.ts userDataName).
  appId: "com.blockconcepts.jolt.demo",
  productName: "Jolt Demo",
  files: pkg.build.files.filter((f) => f !== FAKES_EXCLUSION),
  extraMetadata: { joltDemo: true },
  nsis: { ...pkg.build.nsis, artifactName: "Jolt-Setup-${version}-offline-demo.exe" },
};
