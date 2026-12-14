<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# CLAUDE.md — Burst app (`products/burst/app`)

Burst is an Electron app (React 18, TypeScript strict, Vite, pnpm), scaffolded in B01 from the shared shell (as Distill's `products/distill/app`). The repository's root `CLAUDE.md` and `docs/agentic-dev-plan.md` apply.

## Commands (run in this folder)
| Command | What |
| --- | --- |
| `pnpm install` | dependencies (lockfile committed) |
| `pnpm dev` | Vite dev server on http://localhost:1420 |
| `pnpm build` | `tsc --noEmit`, `dist/` (page), `dist-electron/native.cjs` (main-process TS) |
| `pnpm test` | Vitest (jsdom; node per file where marked) |
| `pnpm lint` | ESLint flat config |
| `pnpm e2e` | Playwright, Chromium: starts the fake (`pnpm fake`, port 4317) and the dev server with `VITE_BURST_FAKE_URL`; specs get `BURST_FAKE_URL` (uses `/opt/pw-browsers/chromium` when present; never `playwright install`) |
| `pnpm fake` | the fake Netting server (`BURST_FAKE_PORT`, token `test-token`) |
| `xvfb-run -a pnpm e2e:electron` | builds, then Playwright Electron tests |
| `pnpm dist` | Windows NSIS installer `Burst-Setup-${version}.exe` (not run by agents) |

## Layout
- `electron/main.cjs` main process (burst:// origin, CSP, window "Burst", user data `Burst`); `electron/preload.cjs` exposes `window.burst`; `electron/icons/` byte copies of `design/app-icons/Burst/white-on-mauve/`.
- `src/sidebar/` left sidebar (B06): mini month, filters, Local | Shared, this device; `src/shell/persist.ts` saved settings; `src/native/settings.ts` settings.json (main process).
- `src/data/` data client, config, time helpers, blocks (merge + side-by-side layout), week sync (B04); `src/views/` planner views (Week, B04; Day, Month and the shared `columns.tsx` with lanes, B05).
- `src/main.tsx` entry; `src/App.tsx` window frame; `src/ds/` design-system pieces (`BurstMark`, inline, `currentColor`); `src/shell/` tokens (`shell.css`), store and hook (`store.ts`), look (`theme.ts`); `src/native/` main-process logic, Electron modules passed in, never imported.
- Design tokens: `@design-system` alias to `../../collide/design-system/` (read only).
- `reference/HOOK.md` the test hook `window.__burst.state()`.
- Tests: `src/**/*.test.ts` (unit), `e2e/` (browser), `e2e-electron/` (Electron). Acceptance tests are Lydia's; the Coder never edits them (see `TEST-CONTRACT.md`).

## Rules
- SPDX `AGPL-3.0-only` in the first 3 lines of every source file. Design tokens only; accent `#8F8793`.
- No other product's name in user-visible strings of `src/`. Invented data only. No network beyond localhost; no real Claude Code CLI calls.
- Keep only dependencies that are used. Do not commit `node_modules`, `dist*`, test output.
