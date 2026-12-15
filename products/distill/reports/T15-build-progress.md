<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T15 Test build and handoff: build progress (Hrongar, 2026-12-15 12:06Z)

Branch `distill/T15-test-build`. Spec: `app/test/T15-CONTRACT.md`, ISSUES 105–107. My choices are in ISSUES 109 (A); the test I believe is wrong is ISSUES 108.

## Done
- Demo gate (Jolt T10's model, Distill's names):
  - `src/native/demo.ts`: `DEMO_FLAG`, `DEMO_PARAM`, `demoEnabled`, `demoStartUrl`, `distillDemoOf`, re-exported for `electron/main.cjs` through `native.cjs`.
  - `src/shell/demo.ts`: `showDemoBadge`.
  - The `demo-badge` reads "Demo data" and sits in the left sidebar's top row.
- `electron/main.cjs` behind the gate (packaged demo build plus `--distill-demo` or `DISTILL_DEMO=1`):
  - loads `dist-electron/fakes.cjs` and starts the sample data;
  - uses its own `<userData>/demo` settings;
  - opens `distill://app/?demo=1`.
  - A normal package never loads fakes, and the test variables stay ignored packaged.
- `test/fakes/index.ts` → `dist-electron/fakes.cjs` (a `fakes` entry in `vite.electron.config.ts`). Invented sample data: a fake Netting host with the Shared library "Demo plant" and the Local library "Demo notes", two notes at each root.
- `electron-builder.demo.cjs`: fakes kept, `extraMetadata: { distillDemo: true }`, output `release-demo`, installer `Distill-Setup-${version}-offline-demo.exe`.
- The resedit route:
  - `win.signAndEditExecutable: false` and `afterPack: scripts/after-pack.cjs` (Shatter's hook, Distill's name, win32 only);
  - `resedit` 2.0.3, pinned.
- `package.json`:
  - `build.files` excludes `!dist-electron/fakes.cjs`;
  - new scripts `dist:offline:demo`, `dist:linux-dir:demo`, `build:linux-smoke` (`scripts/build-linux-unpacked.mjs`, Linux only).
- `release` and `release-demo` were already git- and eslint-ignored.

## Suites
- `pnpm build:linux-smoke`: both folders built (`release/linux-unpacked`, `release-demo/linux-unpacked`).
- `xvfb-run -a pnpm e2e:electron`: 109 passed, 1 failed, none skipped. The packaged spec on its own after the last rebuild: 7 of 8. The failure is ISSUES 108, a test bug: its `/e2e/` pattern matches Excalidraw's hashed font names and content hashes in the `app.asar` header. No test or fake file is in the package.
- Vitest: 1395/1395 (81 files). Lint: clean. Build and build:web: OK.
- Lydia runs the full browser e2e and `pnpm ref` in the final suites.

## Not done (A, Grant's)
The Windows installers themselves (`pnpm dist:offline`, `pnpm dist:offline:demo`), resedit on a real exe, signing.
