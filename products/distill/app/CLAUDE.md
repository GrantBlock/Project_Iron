<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# CLAUDE.md — Distill app

Electron (Node main process) + React 18 + TypeScript (strict) + Vite. Package manager: pnpm. Run all commands from this folder. Scaffolded in T1 from the Jolt shell (`../../jolt/app`, itself the Collide shell renamed); the brief is `../SPEC.md`, the design `../../netting/desktop/apps/distill/` (read only), the tasks `../tickets/`, the run `../PLAN.md` and `../ISSUES.md`.

## Commands
- `pnpm install` — install deps (downloads Electron)
- `pnpm dev` — Vite dev server on :1420 (`/` the desktop entry, `/web.html` the web entry)
- `pnpm build` — typecheck + `vite build` of `index.html` to `dist/` (loaded by Electron through `distill://app/`) + the main-process bundle `src/native/ipc.ts` → `dist-electron/native.cjs` (`vite.electron.config.ts`, T5)
- `pnpm build:web` — the web entry `web.html` → `src/web/main.tsx` to `dist-web/` (`vite.web.config.ts`)
- `pnpm test` — Vitest (`src/**/*.test.ts(x)`; `vitest.config.ts` keeps `new URL(.., import.meta.url)` a file: URL in tests)
- `pnpm lint` — ESLint (flat config, typescript-eslint)
- `pnpm e2e` — Playwright, chromium only, starts the dev server; `e2e/t1-web-build.spec.ts` runs `pnpm build:web` itself. Uses `/opt/pw-browsers/chromium` if present; never `playwright install` in the cloud box. Pass `--trace off`.
- `xvfb-run -a pnpm e2e:electron` — build + Electron e2e (`e2e-electron/`, `launch.ts` sets `DISTILL_E2E=1` and adds `--no-sandbox` as root)
- `pnpm ref` — the reference harness: every spec in `reference/specs/` runs on the design (`Main.dc.html` served over http from `products/netting/desktop` by `scripts/serve-design.mjs` on :4180, with `reference/proto-shim.js`) first, then builds the app and runs on `vite preview` (:4173). `pnpm ref:design`, `pnpm ref:app` run one side.
- `pnpm dist` / `pnpm dist:offline` — Windows installers `release/Distill-Setup-<version>.exe` / `-offline.exe` (not run in the cloud: no Windows builds). `pnpm dist:linux-dir` — `release/linux-unpacked/`. No update feed.

## Layout
- `index.html`, `web.html` — title Distill, favicon `favicon.svg` (Vite `publicDir` is `electron/icons/`)
- `src/main.tsx` — desktop entry: the desktop platform when `window.distill` is there, else the web stub; `src/web/main.tsx` — web entry; both call `src/start.tsx` (tokens via the `@design-system` alias for `../../collide/design-system`, read only; theme before first paint; mounts `<App>`; installs the hook)
- `src/App.tsx` — the design's frame: the left sidebar's top row `app-header` (mark, "Distill", `collapse-left`; no full-width header, ISSUES 13), the viewing area headed by `tablist`, `New tab` and `sync-pill`, columns `data-col` + `data-testid="col-*"` left 280 px | view | right 300 px, sidebars collapse to 44 px strips (`collapse-left`, `collapse-right`, `aria-expanded`), status bar `status-bar`, Appearance dialog (System, Light, Dark, Aura)
- `src/ds/DistillMark.tsx` — `design/app-icons/Distill/black-on-transparent/distill-icon-512.svg` inline, path data verbatim, `fill="currentColor"`, `data-testid="distill-mark"`; never an image file, never redrawn
- `src/shell/` — `prefs.ts` (`distill.theme`, `distill.aura`; default system / sage), `refState.ts` (`window.__distill.state()`, `reference/HOOK.md`), `shell.css` (app tokens per theme, `--distill-accent: #5C7474` in every theme, the design's sizes), `aura.css` (14 grounds)
- `src/platform/` — `types.ts` (`Platform`: `info()`, `libraries()`, `store.*`, `watch()`, `onFlushRequest()`), `desktop.ts` (over `window.distill`, replies checked with zod), `web.ts` (stub; anything but `info()` throws "not available on web")
- `src/editor/` (T5) — `workspace.ts` (tabs, the one CodeMirror view, autosave through the store, attachments, rename question, external changes), `livePreview.ts` + `markdownExt.ts` (CodeMirror 6 + `@lezer/markdown` live preview), `autosave.ts`, `save.ts`, `assets.ts`, `stats.ts` (pure, Vitest; Coder tests `t5-r2.test.ts`), `EditorArea.tsx`, `TabStrip.tsx`, `commands.ts`, `editor.css`
- `src/sidebar/` (T4) — `model.ts` (keys, order, Recent, per-device memory; pure), `joltLinks.ts` (O4; pure), `sidebar.ts` (the sidebar's state and actions over `platform.store` and the Workspace), `SidebarView.tsx`, `sidebar.css`; `src/editor/joltMarks.ts` marks Local Jolt links in Shared notes
- `src/index/` (T6) — pure: `links.ts` (the per-library link index, Obsidian resolution, `resolveAcross` / `countsAcross` / `backlinksAcross`), `rename.ts` (`planRename`: minimal byte-exact link rewrites), `suggest.ts` (`completeLink`, the `[[` list), `tags.ts` (`buildTagTree`), `forms.ts` (shortest unique link form, relative Markdown paths); app side: `appIndex.ts` (one index per library from `libraries().notes` + `store.read`, kept current from the watcher, own saves and the poll; `state().index`), `batch.ts` (rename / move with link updates as one batch, and its all-or-nothing Undo). `src/editor/linkComplete.ts` (the `[[` autocomplete; Escape with no list draws the cursor's line rendered, A). `src/shell/RightPanel.tsx` + `rightPanel.css` (Outline, Backlinks, Tags · Properties with the raw YAML view, AI notes; collapse state in `localStorage` `distill.rightPanel`). The left sidebar's Tags tree and tag filter are in `SidebarView.tsx` / `sidebar.ts`
- `src/store/transfer.ts` (T4) — Share / Make local between two stores (copy lands first and is read back, the source is checked unchanged, then a Local source goes to its trash and a Shared one is set aside under `.distill/transferred/`; a failure or change rolls the target back)
- `src/native/` — main-process TypeScript: `libraries.ts` (T3), `ipc.ts` (T5: the IPC over the T3 store, `event.senderFrame` checked), bundled to `dist-electron/`
- `electron/` — `main.cjs` (window titled Distill, `distill://` protocol serving `dist/`, `__distillMain` with `DISTILL_E2E=1` unpackaged, `DISTILL_DEV_URL`, loads `dist-electron/native.cjs`, holds a window's close until the page has flushed every tab (5 s at most), a CSP header on the app's HTML), `preload.cjs` (`window.distill`: `info`, `libraries`, `store` incl. T4 `mkdir`/`move`/`delete`/`restore`/`listTrash`/`purge`/`transfer`, `watch`, `onFlush`); `DISTILL_NETTING_URL` / `DISTILL_NETTING_TOKEN` give Shared libraries a host only unpackaged with `DISTILL_E2E=1` (T4), `icons/` (byte copies of `design/app-icons/Distill/white-on-slate/`)
- Tests by Lydia (never edit): `e2e/`, `e2e-electron/`, `src/t1-*.test.ts`, `src/platform/t1-platform.test.ts`, `reference/fixture.ts`, `reference/targets.ts`, `reference/specs/`, `reference/SPECS.md`, `test/CONTRACT-TESTS.md`

## Rules
- SPDX `AGPL-3.0-only` first line on every source file. Design tokens only. Invented data only. No "Collide" in `src/` strings (except "Send to Collide").
- Never edit `products/collide/`, `products/jolt/`, `products/netting/` or `design/`.
