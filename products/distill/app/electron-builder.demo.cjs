// SPDX-License-Identifier: AGPL-3.0-only
// T15 (ISSUES 105, Jolt T10 as the model): the demo flavour, `pnpm dist:offline:demo` (Windows, Grant's) and `pnpm dist:linux-dir:demo` (the cloud's
// smoke). The same build as package.json "build" with three differences: the sample data (dist-electron/fakes.cjs) stays in the package, the packaged
// package.json gets `distillDemo: true`, and the output is release-demo/ with the installer Distill-Setup-<version>-offline-demo.exe. The app starts
// the sample data only when launched with --distill-demo or DISTILL_DEMO=1 (src/native/demo.ts) and then shows the "Demo data" badge.
/* global require, module */
/* eslint-disable @typescript-eslint/no-require-imports */
"use strict";

const pkg = require("./package.json");

const FAKES_EXCLUSION = "!dist-electron/fakes.cjs";

module.exports = {
  ...pkg.build,
  files: pkg.build.files.filter((f) => f !== FAKES_EXCLUSION),
  extraMetadata: { distillDemo: true },
  directories: { ...pkg.build.directories, output: "release-demo" },
  nsis: { ...pkg.build.nsis, artifactName: "Distill-Setup-${version}-offline-demo.exe" },
};
