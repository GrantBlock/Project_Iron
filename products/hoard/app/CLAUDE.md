# CLAUDE.md — Hoard app

PWA: Vite + React 18 + TypeScript (strict), pnpm. Base path `/hoard/`. Run every command from this folder. Brief `../SPEC.md`, tasks `../tickets/`, run `../PLAN.md` and `../ISSUES.md`, test contract `TEST-CONTRACT.md` (Tester's; tests in `test/` and `e2e/` are never edited by the Coder).

## Commands
- `pnpm install` — install deps
- `pnpm dev` — Vite dev server on :5174 (`/hoard/`); proxies `/api` and `/__fake` to the fake, so run `pnpm fake` alongside. No service worker in dev.
- `pnpm build` — `tsc --noEmit` + `vite build` to `dist/` (also writes `dist/sw.js` from `sw/sw.js` with the precache list)
- `pnpm fake` — the fake Netting server on `HOARD_FAKE_PORT` (default 4318), loopback only: `/api/v1/*`, `/__fake/*` test control, `dist/` under `/hoard/`
- `pnpm test` — Vitest (jsdom)
- `pnpm lint` — ESLint (flat config, typescript-eslint)
- `pnpm e2e` — Playwright, Chromium only, 390×844 and 360×800; its `webServer` runs `pnpm build && node fake/server.mjs`. Uses `/opt/pw-browsers/chromium` if present; never `playwright install` in the cloud box.

## Layout
- `src/App.tsx` — the shell (route, theme, `window.__hoard` hook); `src/main.tsx` — mount + service worker (production only)
- `src/components/` — `MobileHeader`, `TabBar`, `MobileComposer`, `ActionCard`, `EmptyState`, `Icon`, `HoardMark` (path data of `design/app-icons/Hoard/black-on-transparent/hoard-icon-512.svg`, `currentColor`; never redrawn)
- `src/screens/` — Home and the placeholder screens; `src/shell/` — tabs, routes, theme, hook
- `src/design/tokens.css` — Hoard tokens and `@font-face` (bundled Overpass, Overpass Mono); `src/app.css` — shell styles
- `public/` — `manifest.webmanifest`, `icons/` (byte copies of `white-on-gold/`), `fonts/` (byte copies)
- `fake/` — `server.mjs` (entry), `router.mjs` (route table), `routes/*.mjs` (one module per task, listed in `routes/index.mjs`), `state.mjs` (in-memory fixtures, invented only), `static.mjs`, `http.mjs`
