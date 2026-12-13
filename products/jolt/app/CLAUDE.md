# CLAUDE.md — Jolt app

Electron (Node main process) + React 18 + TypeScript (strict) + Vite. Package manager: pnpm. Run all commands from this folder. Scaffolded in T1 from the Collide shell (`../../collide/app`), the same way as Frag's T1 (`../../frag/app/CLAUDE.md`); the brief is `../SPEC.md` ("Run brief"), the layout `../README.md` ("Prototype layout") and `../design/prototype/index.html`, the tasks `../tickets/`, the run `../PLAN.md` and `../ISSUES.md`.

## Commands
- `pnpm install` — install deps (downloads Electron; no other system packages)
- `pnpm dev` — Vite dev server on :1420 (browser)
- `pnpm electron:dev` — Electron window on the Vite dev server (`JOLT_DEV_URL`; needs a display; as root on Linux add `--no-sandbox`)
- `pnpm build` — typecheck + production build to `dist/`, then `pnpm build:electron`
- `pnpm build:electron` — main-process bundle: `src/native/` → `dist-electron/native.cjs` (`electron/main.cjs` loads it)
- `pnpm lint` — ESLint (flat config, typescript-eslint)
- `pnpm test` — Vitest (jsdom), files `src/**/*.test.ts(x)`; `vitest.config.ts` turns `new URL(` into `new globalThis.URL(` in test files so `new URL("..", import.meta.url)` stays a file: URL (Frag's `plainImportMetaUrl`)
- `pnpm e2e` — Playwright, chromium only, starts the dev server; uses `/opt/pw-browsers/chromium` if present. Do not run `playwright install` in the cloud box. Pass `--trace off`.
- `pnpm e2e:electron` — build + Electron e2e (`e2e-electron/`); on Linux run `xvfb-run -a pnpm e2e:electron` (`launch.ts` adds `--no-sandbox` as root). `launch.ts` starts the app with `JOLT_E2E=1` (the main-process hook `globalThis.__joltMain`; ignored by a packaged app) and its own user-data folder.
- `pnpm ref` — the reference harness: builds the app, then every spec in `reference/specs/` runs against the prototype (`../design/prototype/index.html`, file://, with `reference/proto-shim.js`) and the app (`vite preview` on port 4173). `pnpm ref:prototype` (no build, no server) and `pnpm ref:app` run one side. Every spec runs on both projects. Known prototype failure until Grant answers (ISSUES 5): "the default theme is Aura with the flame accent" (the prototype reports `theme: "system"`), so `pnpm ref` and `pnpm ref:prototype` show exactly that one failure.
- `pnpm dist` — build + Windows installer `release/Jolt-Setup-<version>.exe` (NSIS, per-user) and `release/Jolt-<version>-portable.exe`. Not run in Run 1 (no Windows builds; T10 is Linux only). No update feed (no `build.publish`).

## Layout
- `index.html` — title Jolt, favicon `favicon.svg` (Vite's `publicDir` is `electron/icons/`)
- `src/main.tsx` — imports the design tokens read only from Collide (`@design-system/styles.css`, the alias in `vite.config.ts` for `../../collide/design-system`; the alias keeps "Collide" out of `src/` strings, `src/t1-package.test.ts`), then `shell/aura.css` and `shell/shell.css`; applies the theme before the first paint
- `src/ds/` — design-system components copied from Collide (Icon with bundled lucide-static glyphs, Button, …; Jolt adds arrow-left/right/up, clipboard, panel-left/right to `icons.ts`) and `JoltMark.tsx`: `../../../design/app-icons/Jolt/black-on-transparent/jolt-icon-512.svg` inline (path data and rounded clip verbatim, the file's black fill left out), `fill="currentColor"`, `data-testid="jolt-mark"`. Never an `<img>` of the mark; never redraw or recolour it.
- `src/shell/` — `Shell.tsx` (T1 window frame, no behaviour yet: title bar `titlebar` with the mark, "Jolt", folder tabs (`folder-tab`, role tab; one: Shared) and + (`new-tab`), Appearance on the right; address bar (Back, Forward, Up, Refresh, folder tile, name over the monospace path and location suffix, search); columns `data-col` + `data-testid="col-*"`: `open` (flex, Collide dotted canvas) | `sidebar` 260 px | `files` 530 px while Open is expanded, else the rest | `clipboard` 270 px; Open and Clipboard collapse to 44 px strips (`collapse-open`, `collapse-clipboard`, `aria-expanded`) with their icon and vertical name, in memory only (A); status bar text only; Appearance dialog: System, Light, Dark, Aura and the 14 grounds), `prefs.ts` (localStorage `jolt.theme`, `jolt.aura`; default Aura Lichen), `refState.ts` (`window.__jolt.state()`, `reference/HOOK.md`), `shell.css` (app tokens per theme: Light, Dark, Aura; the flame accent `--jolt-accent: #E25822` in every theme; the prototype's sizes as tokens; Collide scrollbars), `aura.css` (the 14 Aura grounds)
- `electron/` — `main.cjs` (thin: the window, `jolt://` protocol, tray, wiring, `__joltMain` with `JOLT_E2E=1` unpackaged), `preload.cjs` (`window.jolt`; a sandboxed preload can only require `electron`), `icons/` (`icon.png`, `icon.ico`, `favicon.svg`: byte-identical copies of `../../../design/app-icons/Jolt/white-on-flame/` `favicon-512.png`, `favicon.ico`, `favicon.svg`, ISSUES 3)
- `src/native/` — main-process logic in TypeScript, unit-tested with fakes (Electron and Node modules are passed in, never imported): `shell.ts` (app name, scheme, dev URL, `jolt://` file mapping, `testHookEnabled`), `settings.ts` (`settings.json` in the user-data folder `%APPDATA%/Jolt/`; no fields in T1, T9 adds them; secrets never go here), `ipc.ts` (IPC table, Jolt's own pages only), `bridge.ts` (type of `window.jolt` and its channels), `tray.ts` (tray icon, tooltip Jolt)
- `reference/` — the harness: `playwright.config.ts` (projects `prototype` and `app`), `proto-shim.js` (the prototype's `__jolt.state()` and test ids, derived from its DOM at runtime; never edit the prototype), `HOOK.md`; Lydia's `fixture.ts`, `targets.ts`, `SPECS.md`, `specs/`. Output in `reference-out/` (not committed)
- `e2e/`, `e2e-electron/`, `src/t1-package.test.ts`, `reference/specs/` — acceptance tests written by Lydia; Coders never edit them

## Rules
- Use design-system tokens only (`var(--...)`); no hardcoded colours, fonts, spacing, radii or motion values outside the token layer of `shell.css`. Never redraw the mark; icon files are byte copies.
- Never edit `../../collide/`, `../../shatter/`, `../../frag/`, `../../netting/`, `../design/` or `../../../design/`.
- No dependency beyond Collide's list without Planner approval in `../PLAN.md`.
- SPDX `// SPDX-License-Identifier: AGPL-3.0-only` as the first line of every source file in `src/` and `electron/`.
- Every task ships with tests. Commit messages start with the task ID (`T2: ...`).
- Never commit secrets, real device or tailnet names, IPs, `node_modules`, `dist`, `dist-electron`, `release`, `reference-out` or `test-results`. Fixtures are synthetic.
- No "Collide" in user-visible strings of `src/` (except "Open in Collide to edit"): `src/t1-package.test.ts` checks it.
- Never call the real Claude Code CLI or any AI API from the app or the tests.
