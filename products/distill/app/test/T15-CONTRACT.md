<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T15 contract: the test build and its smoke tests (Lydia, before the build)
Tests: `test/t15-build.test.ts` (package.json and the build files), `test/t15-demo.test.ts` (the demo gate and badge), `e2e-electron/t15-packaged.spec.ts` (the packaged Linux app). No Windows build runs anywhere and no real Claude Code CLI is called.

## Build config (package.json, `electron-builder.demo.cjs`, `scripts/`)
- Version `0.1.0`. `pnpm dist:offline` names `Distill-Setup-${version}-offline.exe`; `pnpm dist` keeps `Distill-Setup-${version}.exe`. Icon `electron/icons/icon.ico` (a real .ico) for the exe, installer and uninstaller; `icon.png` for Linux.
- Windows: NSIS, x64 only. **The resedit route, no Wine** as Shatter's T51: `win.signAndEditExecutable: false` (electron-builder's own step runs rcedit and needs Wine on Linux) and `build.afterPack: "scripts/after-pack.cjs"`, which edits the exe's icon and version with `resedit` (a pinned devDependency), for win32 only (`versionParts`, `default`). Nothing mentions Wine, rcedit, signing or publishing.
- A normal package ships `dist/**`, `dist-electron/**` (minus `!dist-electron/fakes.cjs`), `electron/**`; no tests, no fakes, no `distillDemo`.
- **Demo flavour** (as Jolt T10): `electron-builder.demo.cjs` = the same build with the fakes kept, `extraMetadata: { distillDemo: true }`, installer `Distill-Setup-${version}-offline-demo.exe`, output `release-demo`. `pnpm dist:offline:demo` (Windows, Grant's), `pnpm dist:linux-dir:demo` (cloud). The fakes are a separate bundle `dist-electron/fakes.cjs` built from `test/fakes/index.ts` (vite.electron.config.ts entry `fakes`).
- `pnpm build:linux-smoke` = `node scripts/build-linux-unpacked.mjs`: builds `release/linux-unpacked` and `release-demo/linux-unpacked` (`dist:linux-dir`, then `dist:linux-dir:demo`), nothing for Windows. `release` and `release-demo` are git-ignored (and eslint-ignored).

## The demo gate (`src/native/demo.ts`, `src/shell/demo.ts`)
`DEMO_FLAG = "--distill-demo"`, `DEMO_PARAM = "demo"`, `demoEnabled(isPackaged, distillDemo, argv, env)` (true only packaged, `distillDemo === true`, and the exact flag or `DISTILL_DEMO === "1"`), `demoStartUrl(url)` (only `?demo=1`), `distillDemoOf(pkg)`, `showDemoBadge(search, hasBridge)`. `electron/main.cjs` uses them: packaged + demo build + switch loads `fakes.cjs` and starts a fake host with sample libraries (a Shared library and a Local one, notes at their roots), and opens `distill://app/?demo=1`. The page shows `data-testid="demo-badge"`, text exactly "Demo data". A normal package never loads fakes whatever the switch; the test variables (`DISTILL_E2E`, `DISTILL_DEV_URL`, `DISTILL_NETTING_*`, `DISTILL_AGENT_*`, `DISTILL_CLAUDE_URL`, `DISTILL_PC_NAME`, `DISTILL_FAKE_CREDENTIALS_FILE`) are ignored packaged (they already are: `!app.isPackaged`), also in the demo.

## The packaged smoke (`e2e-electron/t15-packaged.spec.ts`)
Starts `release/linux-unpacked/distill` and `release-demo/linux-unpacked/distill` with `electron.launch({ executablePath })`, no DISTILL_E2E. A folder that is not built skips its tests with "run `pnpm build:linux-smoke` first". Normal: title "Distill", `app-root` visible, packaged, one window, no badge, no `note-row`; with every test variable set the fake host sees no request, `__distillMain` is undefined and the dev URL is not loaded; the demo switch does nothing; `app.asar` has no fakes. Demo: the switch or `DISTILL_DEMO=1` shows the badge and at least two `note-row`s with a `library-header`; no switch means no badge and no notes; test variables are still ignored.

## Not tested (A)
The Windows installer itself (Grant's check), resedit on a real PE file, signing, auto-update, a real second Linux machine, the real Claude Code CLI.
