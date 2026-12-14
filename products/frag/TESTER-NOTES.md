# Frag — Tester notes (checks for Grant on Windows)

Lydia (Tester) and the Planner add a line for every check the cloud cannot run. Grant ticks them on his PCs.

## From T2–T3 (2026-12-11)
- [ ] A real minimize shows the Frag circle; Take shot hides Frag for the shot; the circle never appears in a shot; with several monitors the right screen is taken.

## Engine (T4, R2)
- [ ] Claude Code CLI signed in on each PC; `claude auth status` reports the login as T4 expects (ISSUES 3).
- [ ] Spike R2: `claude -p` reads a PNG path on Windows (path inside `%APPDATA%\Frag\Local\captures\`), answers in ≤ 10 s for a typical shot.
- [ ] With the CLI signed out, Frag hides Send and says why.
- [ ] Windows `claude.cmd` (ISSUES 4): with Claude Code installed by npm (only `claude.cmd` on PATH) the status bar says `Engine: Claude (this PC)` and a question about a shot answers; a 60 s timeout leaves no `claude`/`node` process behind in Task Manager; with "Claude Code path" set to claude.exe it also works.

## Run 1 final suites (T12)

Lydia, 2026-12-12, branch `frag/T12-test-build` (all of T1 to T11), Linux cloud box, no app code changed. Each app's own scripts; no real `claude` was run. Paths are under `products/<app>/app/`.

| Frag app | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | ok |
| `pnpm test` (Vitest) | 55 files, 577 passed |
| `pnpm lint` | clean |
| `pnpm build` | ok |
| `pnpm e2e --trace off` (browser) | 24 passed |
| `xvfb-run -a pnpm e2e:electron --trace off` | 17 passed |
| `npx electron-builder --linux dir --publish never` | ok; `release/linux-unpacked/` 263 MB, main binary `release/linux-unpacked/frag` (186 MB), app in `resources/app.asar` |

| Collide | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | ok |
| `pnpm test` | 68 files, 701 passed |
| `pnpm lint` | 11 errors (known, pre-existing: `electron/main.cjs` timers, `reference/compare-shots.mjs`) |
| `pnpm build` | ok |
| `pnpm e2e --trace off` | 119 passed, 2 failed: `headerT50.spec.ts:117` and `:159` (known, pre-existing) |
| `xvfb-run -a pnpm e2e:electron --trace off` | 35 passed, 1 skipped, 1 failed: `storage.spec.ts:40` (known flaky; it failed in this run) |
| `npx electron-builder --linux dir --publish never` | ok; `release/linux-unpacked/` 266 MB, main binary `release/linux-unpacked/collide` (186 MB) |

| Shatter | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | ok |
| `pnpm test` | 91 files, 634 passed, 1 skipped |
| `pnpm lint` | clean |
| `pnpm build` | ok |
| `pnpm e2e --trace off` | 106 passed |
| `xvfb-run -a pnpm e2e:electron --trace off` | 24 passed, 1 skipped |
| `npx electron-builder --linux dir --publish never` | ok; `release/linux-unpacked/` 264 MB, main binary `release/linux-unpacked/shatter` (186 MB) |

Notes: each build downloaded the Electron 33.4.11 Linux zip from github.com through the proxy without trouble. electron-builder warned "Cannot detect repository" (no `repository` in package.json; harmless with `--publish never`). `release/` is in each app's `.gitignore`; `git status` is clean of release and dist folders. No Windows `.exe` was built (waits for Grant's word).

### Windows-only checks for Grant (the cloud could not run these)
- [ ] Frag in Collide on Windows: the Frag button opens the dock; Take shot / a question captures only Collide's viewing area (`webContents.capturePage`), never the whole screen; the answer appears with Seen / Assumed; the Frag thread is in memory only (lost on restart, ISSUES 15).
- [ ] Frag in Shatter on Windows: with a web view and with a VNC view open, a question captures only the view (not the sidebar); Pin to Clipboard adds a clip "Frag answer: ..." ; Pause capture, no open view and a stale view each give the stated message; the chat survives switching sessions (ISSUES 17).
- [ ] Host + Connected over the tailnet, once the host binds a tailnet address: the host PC in Frag host mode and a second PC in Connected PC mode with the host's tailnet name and the access password; a Shared thread made on one PC shows on the other; with the host off, changes queue as "waiting for host" and sync when it returns.
- [ ] Windows installers (`pnpm dist` in each app) build and install per-user, and the in-app mark and icon look right on a light and a dark taskbar.
