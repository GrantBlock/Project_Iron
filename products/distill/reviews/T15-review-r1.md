<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T15 review, round 1 (Farengar, Reviewer Team A)

Scope: `git diff 32a6a183 HEAD` (21 files at 0bd17c3b) plus Lydia's 6714518d (the ISSUES 108 fix, already on the branch when I pulled): Lydia's e91388e5, Hrongar's 0aaf7757, 15bdb385, 0bd17c3b. Inputs read: `tickets/T15.md`, `app/test/T15-CONTRACT.md`, `reports/T15-build-progress.md`, ISSUES 105 to 109. Run by me in `products/distill/app`: `pnpm test` 1395/1395 (81 files); `pnpm lint` clean; `pnpm build` ok; `pnpm build:linux-smoke` built both unpacked folders (no Windows build, no Wine, no signing); `xvfb-run -a playwright test -c playwright.electron.config.ts e2e-electron/t15-packaged.spec.ts` 8 passed, 1 failed (a test bug, below). I inspected both packaged `app.asar` files with a script. The tree is unchanged apart from this file (release folders are git-ignored).

## Verdict: APPROVE the build, with one test fix for Lydia

The demo gate, the packaging and the sample data are right, and I found no must-fix in the app or the build. One packaged test, "no fakes are in the package", fails on my build because it reads the asar the wrong way (below); it needs a fix before the final suite so that it passes on every build, not only on some.

## Test fix required (Lydia, before the final run)

1. **`t15-packaged.spec.ts` "no fakes are in the package" reads `package.json` out of the asar at the wrong offset.** It computes the data start as `16 + headerLen`, where `headerLen = readUInt32LE(12)` is the length of the header's JSON. The asar data actually starts at `8 + readUInt32LE(4)` (the header size, which pads the JSON to a multiple of 4). The two agree only when the JSON length is a multiple of 4. In my build the JSON is 111,394 bytes (header size 111,404), so the offset is 2 bytes short, `body` begins with `;\n{`, and `JSON.parse(body)` throws at line 123. It passed for Hrongar on a different build, so it is build-dependent and would fail unpredictably. With the right offset, my packages read: normal `release/`: `distillDemo` undefined, `dist-electron` = `chunk-contract-*.cjs`, `native.cjs`; demo `release-demo/`: `distillDemo` true, `dist-electron` adds `fakes.cjs`. So the app is right and the check is wrong. Fix: `const dataStart = 8 + bytes.readUInt32LE(4)`. A second, small point in the same test: `expect(header).not.toContain("distillDemo")` can never fail (the header lists file names and hashes, not contents); the body check after it is the real one, so drop or reword the header line.

## ISSUES 108 (the bare `e2e` pattern)

Lydia's fix (6714518d) is right: `/"e2e(-electron)?"|"test"|fakes\.cjs|fake-netting|fake-ai|fake-transcribe/` matches quoted folder or file names, so it catches a header with a `"e2e"`, `"e2e-electron"` or `"test"` entry or any of the fake files, and it does not match Excalidraw's `Xiaolai-Regular-...e2e...woff2` font names or the hex in integrity hashes (the proving cases are in a self-test at the top of the spec: five bad headers caught, four good ones passed). I confirmed on the real asar that none of the quoted names occurs. The test is no weaker than before for what matters (`fakes.cjs`, `fake-*`), and stronger on the quoted folder names.

## 1. The demo gate

- **A normal package can never load the fakes.** `build.files` ends `dist/**`, `dist-electron/**`, `!dist-electron/fakes.cjs`, `electron/**`, `!node_modules`; the negation follows the include, and the normal asar I built has no `fakes.cjs` (checked) and no `distillDemo`. The only shared chunk, `chunk-contract-*.cjs`, is the Netting contract (zod schemas) used by both bundles; it has no fake code (I grepped for `startFakeNetting`, `FAKE-` and `fake-netting`: none in `native.cjs` or the chunk, seven hits in `fakes.cjs`).
- **The gate is exact.** `demoEnabled(isPackaged, distillDemo, argv, env)` is true only when packaged, `distillDemo === true` (strict, a string or 1 is false), and `argv` contains exactly `--distill-demo` or `DISTILL_DEMO === "1"` (exactly). `distillDemo` is read from the packaged `package.json`; only `electron-builder.demo.cjs` writes it (`extraMetadata`). A demo flag in a normal package does nothing (a Playwright test starts the normal build with `--distill-demo` and `DISTILL_DEMO=1` and shows no badge and no sample notes). Unpackaged, the demo never turns on.
- **The test environment variables are ignored when packaged, the demo included.** Every reader (`nettingFromEnv`, `agentFromEnv`, `claudeFromEnv`, `pcNameFromEnv`, the fake credentials, `DISTILL_DEV_URL`, `__distillMain`) already checks `!app.isPackaged && DISTILL_E2E === "1"`; the demo branch is `netting: demoNetting || nettingFromEnv()`, and `nettingFromEnv()` is null when packaged. Packaged tests start both flavours with every variable set and check the fake host sees nothing, `__distillMain` is undefined, the start URL is not the dev URL, and the demo URL is exactly `distill://app/?demo=1`.
- **The badge is a label only.** `showDemoBadge(search, hasBridge)` needs the desktop bridge and `?demo=1`; the page chooses nothing and a browser tab with `?demo=1` shows nothing. The sample host is the repo's fake Netting on `127.0.0.1` (random port), and its token is random per run (`randomBytes(16)`), not a constant.
- **The demo's settings are kept apart.** `app.setPath("userData", <userData>/demo)` runs at module load, before `whenReady`, so the settings file, `libraries.json`, the credential store and Chromium's own storage for the page all live under `<userData>/demo`; the demo's sample `libraries.json` is written there only, and the Local sample notes go in `<userData>/demo/Demo notes` (written once, never over an existing file). A real user's libraries are never replaced.
- If a demo is requested but the package has no fakes, `startDemo` throws a sentence ("install the demo build"); fine, it cannot start fakes it does not have.

## 2. Packaging

`build.files` carries no `test`, `e2e`, `src`, `reference`, `dist-web*` or `release` entry (`t15-build.test.ts` checks each entry and that the negation comes after the include). The asar I built holds `dist`, `dist-electron`, `electron` and `package.json`, nothing from the tests. `release` and `release-demo` are in `.gitignore` and the ESLint ignores (`git check-ignore` confirms both). No Wine, rcedit or signing appears in any script or config field (a test greps for them); there is no `publish` (the harmless "cannot detect repository" line is electron-builder's own). The Windows scripts (`dist`, `dist:offline`, `dist:offline:demo`) are not run by anything; `build:linux-smoke` builds only the two Linux folders, which is all I ran. `nsisWeb` is kept because T1 checks its artifact name.

## 3. `scripts/after-pack.cjs` (resedit)

It is a no-op unless `electronPlatformName === "win32"` (a Vitest test calls the hook with `linux` and gets `undefined`). For win32 it uses resedit's documented calls in the right order: `NtExecutable.from` the exe, `NtExecutableResource.from`, `IconFile.from` the `.ico`, `IconGroupEntry.replaceIconsForResource` on the first group (or id 1, language 1033), `VersionInfo` from the entries or `createEmpty`, `setFileVersion` and `setProductVersion` with four numbers (`versionParts`: `0.1.0` -> 0,1,0,0, `1.2.3-beta.4` -> 1,2,3,0), `setStringValues` for each language (description, product name, internal name, original file name, company, copyright, file and product version), `outputToResourceEntries`, `outputResource`, `generate`, write back. It reads the icon from `electron/icons/icon.ico` and the names from `appInfo`. `win.signAndEditExecutable: false` stops electron-builder's own rcedit step, which would need Wine; the installer's icons come from NSIS (`installerIcon`, `uninstallerIcon`). `resedit` is pinned `2.0.3` (exact) with an integrity hash in the lockfile, a devDependency only. The edit of a real PE file is the one thing I could not check here; it is Grant's Windows check (contract "Not tested", TESTER-NOTES).

## 4. The sample data

`test/fakes/index.ts` holds invented text only: a Shared library "Demo plant" (`Welcome.md`, `Line 1 jams.md`) and a Local library "Demo notes" (`Scratch.md`, `Ideas.md`), a made-up "roller 14" jam and two to-do lines. No address, key, person, company or real plant detail; the fake host listens on `127.0.0.1` only. Nothing private is in the diff (I grepped the added lines for addresses, keys and personal data: none), every new source and script file has the SPDX line, and the repository stays safe to be public.

## 5. The (A) items in ISSUES 105 to 109 (Grant decides)

- **105 (the demo flavour, Jolt T10 as the model):** accepted; it follows the working Jolt model and the gate is stricter than most.
- **106 (the resedit route):** accepted; it is the only Wine-free way and Shatter already uses it.
- **107 (two unpacked folders, a smoke that skips when not built, a scrubbed environment, no Windows build):** accepted. Note the skip: a packaged test suite that skips when the folders are missing is green without proving anything, so the final suite must run `pnpm build:linux-smoke` first (as I did).
- **109 (1) the demo keeps its own settings; (2) the sample data; (3) the badge in the left sidebar's top row; (4) two bundle entries with a shared chunk both packages carry; (5) `resedit` 2.0.3 and Shatter's hook; (6) `build.files`:** all accepted. For (4): the shared chunk is only the Netting contract, so carrying it in both is right; keep it that way (a future import of test code into that chunk would put fakes in a normal package, and the "no fakes" test, once its offset is fixed, is what would catch it).

## Nits

1. The packaged demo starts the fake host on a random port with a random token, but it also keeps the sample Local notes in the demo's folder between runs; a note a user edits there stays (by design). Say so in TESTER-NOTES.
2. `electron-builder.demo.cjs` spreads `pkg.build`, so any future field added to the normal build reaches the demo too (intended); the Vitest test pins `win`, `afterPack` and `appId` equal.

## Questions for Grant

None blocking. For the Windows check: run `pnpm dist:offline` and `pnpm dist:offline:demo` on a Windows machine and look at the exe's icon and Details tab (the resedit result) and that the demo's `Demo data` badge appears only with `--distill-demo` or `DISTILL_DEMO=1`.
