# CLAUDE.md — Hoard app

PWA: Vite + React 18 + TypeScript (strict), pnpm. Base path `/hoard/`. Run every command from this folder. Brief `../SPEC.md`, tasks `../tickets/`, run `../PLAN.md` and `../ISSUES.md`, test contract `TEST-CONTRACT.md` (Tester's; tests in `test/` and `e2e/` are never edited by the Coder).

## Commands
- `pnpm install` — install deps
- `pnpm dev` — Vite dev server on :5174 (`/hoard/`); proxies `/api` and `/__fake` to the fake, so run `pnpm fake` alongside. No service worker in dev.
- `pnpm build` — `tsc --noEmit` + `vite build` to `dist/` (also writes `dist/sw.js` from `sw/sw.js` with the precache list)
- `pnpm fake` — the fake Netting server on `HOARD_FAKE_PORT` (default 4318), loopback only: `/api/v1/*`, `/__fake/*` test control, `dist/` under `/hoard/`
- `pnpm test` — Vitest (jsdom), also runs `../packages/*/test` (node environment)
- `pnpm lint` — ESLint (flat config, typescript-eslint) over `app/`, then over `../packages` with the same config (no DOM globals there)
- `pnpm e2e` — Playwright, Chromium only, 390×844 and 360×800; its `webServer` runs `pnpm build && node fake/server.mjs`. Uses `/opt/pw-browsers/chromium` if present; never `playwright install` in the cloud box.

## Layout
- `src/App.tsx` — the shell (route, theme, `window.__hoard` hook); `src/main.tsx` — mount + service worker (production only)
- `src/components/` — `MobileHeader`, `TabBar`, `MobileComposer`, `ActionCard`, `EmptyState`, `Icon`, `HoardMark` (path data of `design/app-icons/Hoard/black-on-transparent/hoard-icon-512.svg`, `currentColor`; never redrawn)
- `src/screens/` — Home and the placeholder screens; `src/shell/` — tabs, routes, theme, hook
- `src/client/` — the `getClient()` singleton (`@hoard/netting-client`) and its IndexedDB storage (database `hoard`, memory fallback)
- `../packages/netting-api` — zod contract + `openapi.yaml`; `../packages/netting-client` — auth, retries/backoff, SSE, cache, outbox, uploads. Imported as `@hoard/*` via `aliases.ts` (vite, vitest) and `tsconfig` `paths`
- `src/design/tokens.css` — Hoard tokens and `@font-face` (bundled Overpass, Overpass Mono); `src/app.css` — shell styles
- `public/` — `manifest.webmanifest`, `icons/` (byte copies of `white-on-gold/`), `fonts/` (byte copies)
- `fake/` — `server.mjs` (entry), `api.mjs` (/api/v1 pipeline: log, faults, auth, idempotency), `faults.mjs`, `router.mjs`, `routes/*.mjs` (one module per area, listed in `routes/index.mjs`; `control.mjs` = `/__fake/*`), `state.mjs` (`freshState()`: data + non-enumerable `rt` runtime), `fixtures.mjs` (invented seeds, `FAKE_TOKEN`), `static.mjs`, `http.mjs` (flat `{ code, message }` errors), `portproxy.mjs` (H7: `<id>.ports.localhost` proxy, test apps, WebSocket echo), `distill.mjs` (H13: fake Distill build under `/hoard/distill/`, `/__fake/distill`)
