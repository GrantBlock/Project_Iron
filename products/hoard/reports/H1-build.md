# H1 build report — Hrongar (Coder, Team A), 2026-12-14

Branch `hoard/H1-scaffold`. Ticket `tickets/H1.md`, contract `app/TEST-CONTRACT.md`.

## What was built
- `app/`: Vite + React 18 + TS strict, base `/hoard/`; `tsconfig.json`, `eslint.config.js`, `vite.config.ts`, `index.html`, `CLAUDE.md`.
- Tokens `src/design/tokens.css` (dark default, light via `prefers-color-scheme`), bundled Overpass / Overpass Mono (byte copies), icons (byte copies of `white-on-gold/`), `manifest.webmanifest` (192, 512, maskable 512).
- `HoardMark`: the 512 SVG's path data inlined, `fill="currentColor"`.
- Shell: `MobileHeader`, `TabBar`, `MobileComposer`, `ActionCard`, `EmptyState`; Home (heading + 3 cards), Jolt/Frag/Ports empty states, Settings placeholder from the avatar.
- `window.__hoard.state()` → `{ version, route, tab, theme, connection: "unknown" }`.
- Service worker: hand-written `sw/sw.js`, filled with a precache list by a small Vite plugin (no PWA plugin); production only; skips `/api/` and `/__fake/`.
- Fake Netting server `fake/`: Node `http`, route table (`routes/index.mjs`, one module per task), in-memory state, `GET /api/v1/health`, `GET|POST /__fake/state`, `POST /__fake/reset`, serves `dist/` under `/hoard/`, loopback only.

## Decisions (A)
- e2e runs the production build served by the fake (as the contract says); `pnpm dev` proxies `/api` and `/__fake` to the fake.
- Light-theme token values are mine (not on the boards).
- Composer shows on Home only (Frag gets its own in H6). Card eyebrows Frag / Jolt / Ports above the ticket labels.
- Avatar is a person glyph, not a letter (no personal initial). Health `relay` = `{ enabled, region: "[relay-1]" }` until H2's schema.
- Tab switches replace history; Settings pushes one entry.

## Test results
- `pnpm build`: pass. `pnpm lint`: pass (0 problems). `pnpm test`: 22/22 passed (4 files).
- `pnpm e2e`: 23 passed, 2 failed, 1 skipped (ref test runs on phone-390 only). Both failures are "dark by default…" (ISSUES 8: Playwright's default colorScheme is light). With only `colorScheme: "dark"` added in a scratch config: 25 passed, 1 skipped.
- Reference screenshots: `reports/H1/Home-design-402x874.png`, `reports/H1/Home-app-402x874.png`; same order header → heading → cards → composer → tab bar. Design vs spec differences: ISSUES 9.

## Review r1 fixes (2026-12-14)
- Must-fix 1: covered by Lydia's `e2e/sw.spec.ts` (no app change needed). Must-fix 2: hero card label is solid white (`color: inherit`).
- Nit 2: the fake returns 404 for missing `/hoard/*` paths with a file extension; only extension-less paths fall back to `index.html`.
- Nit 3: `/__fake/` POSTs and JSON bodies require `content-type: application/json` (415 otherwise; forces a browser preflight, no CORS headers).
- Nit 6: `EmptyState` title is the screen's `<h1>`.
- For Grant (Planner logs it): Nit 1, white on `#9A7420` is 4.29:1 for small text.
- Deferred: Nit 4 full-bleed maskable icon (needs a design asset); Nit 5 e2e for every 44 px target (Tester); Nit 7 11 px labels to 0.75rem (re-check 200 % tab bar fit); Nit 8 SW update strategy when code-splitting arrives; Nit 9 route normalising and Settings/tab history with the tab stacks; Nit 10 split `tsconfig.node.json`; Nit 11 `ref.spec.ts` prefix check (Tester's file).
