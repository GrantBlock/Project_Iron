<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B01 build report (Hrongar, Burst Run 1)

Branch `burst/B01-scaffold`. Built `products/burst/app` from the shared shell, copying Distill's patterns.

## What was built
- `package.json` (`burst`, `Burst`, `com.blockconcepts.burst`, 0.1.0 (A), NSIS `Burst-Setup-${version}.exe`, no update feed); deps React 18 only; dev deps Vite, TypeScript, Vitest, jsdom, Playwright, ESLint, Electron, electron-builder. `pnpm-lock.yaml` committed.
- Configs: Vite (`@design-system` alias, port 1420), Vite electron (`src/native/ipc.ts` → `dist-electron/native.cjs`), Vitest jsdom, Playwright browser (preinstalled Chromium) and Electron, ESLint flat, tsconfig strict.
- `electron/main.cjs` (burst:// origin, CSP without network hosts, title "Burst", user data `Burst`), `electron/preload.cjs` (`window.burst.info()`), icons byte-copied from `white-on-mauve/` (+ `public/favicon.svg`).
- `src/ds/BurstMark.tsx` (path data verbatim from `black-on-transparent/burst-icon-512.svg`, `fill="currentColor"`), `src/shell/shell.css` (Light/Dark tokens, accent `#8F8793`), `src/shell/store.ts` (state + `window.__burst.state()`), `src/App.tsx` (header with mark, Today ‹ ›, Day|Week|Month, Lanes Off|Agent|Device; left sidebar Local|Shared; canvas "No runs loaded"; right sidebar "Run detail"; both collapse).
- `reference/HOOK.md`, `app/CLAUDE.md`, `ISSUES.md` rows 1–2.

## Commands and results
| Command | Result |
| --- | --- |
| `pnpm install` | ok |
| `pnpm build` | ok (tsc, page, native.cjs) |
| `pnpm test` | 3 files, 9 tests passed (Lydia's `b01-package.test.ts`: 6; Coder unit: 3) |
| `pnpm lint` | 0 problems |
| `pnpm e2e` | 8/8 passed |
| `xvfb-run -a pnpm e2e:electron` | 1/1 passed |
