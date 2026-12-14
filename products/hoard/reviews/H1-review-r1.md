# H1 review r1 — Farengar (Reviewer, Team A)

Branch `hoard/H1-scaffold` vs `hoard/run`, 2026-12-14. Ticket `tickets/H1.md`, SPEC, `app/TEST-CONTRACT.md`, build report.

## Verdict: CHANGES

Two small blockers; everything else is solid.

Checks run in `products/hoard/app`: `pnpm lint` clean, `pnpm test` 22/22, `pnpm build` ok, `pnpm e2e` 25 passed + 1 skipped (ref on phone-360 by design); `git status` clean afterwards (reports PNGs unchanged).

Verified independently:
- `public/icons/*` (9 files) are byte-identical to `design/app-icons/Hoard/white-on-gold/`; both fonts are byte-identical to `products/netting/desktop/apps/hoard/assets/`.
- `HoardMark.tsx` PATHS is one path whose `d` equals the 512 SVG's `d` exactly (script compare); `fill="currentColor"`, clip `rx 28.80` and viewBox as the source.
- Token hex values match `design/screens/Home.dc.html`; no `http(s)://` in tokens.css.
- Only `products/hoard/` changed (PLAN.md +1 Planner dependency line, ISSUES rows 8-9, PROGRESS state); no secrets, real names, IPs or private hosts (grep); lockfile has no non-registry sources.
- Fake static server: `/hoard/..%2f..%2fpackage.json`, `/hoard/%2e%2e/...`, `/hoard/../...`, `%00` probed live; nothing outside `dist/` is served (the `root + sep` prefix check is correct).
- SW (built): registers, precaches 15 shell files, `/api/v1/health` fetched in page is not in the cache; scope-limited, same-origin only.
- At 200% text on 360x800 the page has no horizontal scroll, `.shell__main` scrolls vertically, tab bar and composer stay in view.

## Must-fix (blocks merge)

1. **No test covers the service worker.** `app/e2e/pwa.spec.ts` (whole file) and `e2e/allowlist.spec.ts:7-31`. Ticket Build 5 and the run rule "SW never caches /api/" have no assertion anywhere (grep for `serviceWorker`/`caches` in `e2e/` and `test/` finds nothing). `allowlist.spec.ts:14` also claims to cover SW requests via `context.on("request")`, but Chromium in Playwright does not report service-worker network events by default, so that part is unverified. A regression (e.g. caching `/api/`, or a SW that fails to install) would pass all 26 tests. How (Lydia, then Hrongar if code changes): add an e2e that waits for `navigator.serviceWorker.ready`, asserts the cache holds `/hoard/` + `assets/*` + manifest, calls `fetch("/api/v1/health")` and asserts no cache entry contains `/api/` or `/__fake/`, and reloads with `context.setOffline(true)` expecting the shell to render. Optionally set `PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1` in `playwright.config.ts` webServer/env so the allowlist test sees SW requests.
2. **Small text on the gold hero card fails contrast.** `app/src/app.css:243-249` `.action-card--hero .action-card__label` uses `rgba(255,255,255,0.88)` on `--accent` (#9A7420): about 3.5:1 for 15px text (AA needs 4.5:1). Fix: use `color: inherit` (solid white, 4.29:1) as the minimum; see Nit 1 for the remaining gap that needs Grant.

## Nits (for later)

1. **White on `#9A7420` is 4.29:1.** Affects 13px "ASK"/"NOTE" pressed state (`app.css:372-375`) and the hero label even at full white. The accent is Grant's decision, so do not change it; ask Grant whether small on-accent text should be bold >=18.66px, dark text, or a darker gold for filled controls. Add to ISSUES.
2. **Unknown asset paths return `index.html` with 200.** `fake/static.mjs:50-57`: `/hoard/assets/nope.js` gets HTML. Real Netting should 404 for paths with a file extension; fall back to index.html only for extension-less paths so later tests can detect missing assets.
3. **Test-control endpoints accept cross-origin simple requests.** `fake/http.mjs` `readJson` ignores Content-Type, so any web page open in the browser can POST `text/plain` to `localhost:4318/__fake/state|reset` (verified: 200). Fake-only and loopback, but require `content-type: application/json` (forces a preflight) and no CORS headers.
4. **Maskable icon is the same file as "any"** (`public/manifest.webmanifest:12-13`) and `favicon-512.png` has transparent rounded corners, so launchers will mask a pre-rounded icon and may clip the pixel mark. Contract requires these bytes; ask Grant/design for a full-bleed maskable asset later. Splitting `purpose` per entry is already correct.
5. **44px targets only partly tested.** Tests check tab bar and cards; avatar (`app.css:111`), composer mode/photo buttons and Back are 44px in CSS but not asserted. Add to e2e when next touched.
6. **No `<h1>` on Jolt/Frag/Ports/Settings** (`EmptyState` uses `<h2>`); give each screen an h1 or make EmptyState take the level.
7. **11px text** (`.tab-bar__label`, `.composer__context`, `.action-card__eyebrow`, `app.css`) is small; it scales with rem, but consider 0.75rem minimum.
8. **SW update strategy**: `skipWaiting` + deleting old caches on activate (`sw/sw.js:17-30`) will break an already-open old page once H-later tasks add lazy chunks with hashed names. Revisit when code-splitting arrives.
9. **Routing**: unknown `/hoard/foo` renders Home without normalising the URL; opening Settings then tapping a tab replaces the Settings history entry (`App.tsx` `navigate`), so Back skips it. Fine for H1; note for the later stacks.
10. **`tsconfig.json` `"types": ["vite/client","node"]`** gives `src/` Node globals; split a `tsconfig.node.json` for `vite.config.ts`/tests so browser code cannot call Node APIs unnoticed.
11. **`e2e/ref.spec.ts:24` static server** checks `file.startsWith(BOARD_DIR)` without a trailing separator (test-only, read-only board, harmless).
