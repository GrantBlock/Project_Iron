# T10 review round 1 (code only)

Farengar (Reviewer, Team A), 2026-12-13. Branch `jolt/T10-test-build`, commits b39b55a and 025b122. Read-only review (Lydia was running the final suites in the same checkout); `src/native/demo.test.ts` 10/10.

**Verdict: review-passed.** No required changes.

## Checks
- Fakes gating: `demoEnabled(isPackaged, joltDemo, argv, env)` is true only when packaged, `joltDemo === true` (set only by the demo build's `extraMetadata`), and `--jolt-demo` or `JOLT_DEMO === "1"`. `fakesEnabled` still requires unpackaged.
- Normal packaged build: `build.files` keeps `!dist-electron/fakes.cjs`; `JOLT_FAKES`, `JOLT_DEMO`, `--jolt-demo`, `JOLT_E2E` are ignored.
- Demo config `electron-builder.demo.cjs`: spreads `pkg.build`, removes only the fakes exclusion, adds `joltDemo: true` and the `-offline-demo` artifact name. `dist` / `dist:offline` never use it.
- `__joltMain` never exists in a packaged app (demo included).
- Badge shown whenever the demo fakes run; `?demo=1` enables nothing.
- No `build.publish`, no new dependencies, no Windows build. SPDX and tokens fine.

## Nits
1. `${version}` in the `dist:offline*` scripts' `-c.nsis.artifactName` expands to empty in a POSIX shell (works in Windows cmd, matches Frag; Shatter escapes it).
2. The badge could show in a normal packaged app only if the main window navigated to `?demo=1`: harmless.
3. Unpackaged `JOLT_FAKES=1` runs fakes without the badge (dev and e2e only).
4. With the shared user-data folder, the demo's Settings Save can write the real `settings.json` (ISSUES 26).

## ISSUES 26
Acceptable for Run 1. Recommended cheap fix for Grant to decide: when `demo` is true, `app.setPath("userData", <appData>/Jolt Demo)` before `ready`, isolating demo settings and explorer memory. No separate appId needed. Shortcut and fixed port are product questions.

Farengar (Reviewer, Team A)
