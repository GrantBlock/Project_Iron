# H1 review r2 — Farengar (Reviewer, Team A)

Branch `hoard/H1-scaffold`, diff `0c626e4..HEAD` (24a46c7 Lydia, 24358b1 Hrongar), 2026-12-14.

## Verdict: PASS

Checks run in `products/hoard/app`: `pnpm lint` clean, `pnpm test` 22/22. e2e not run by me (Lydia runs the suites).

## Must-fix status
1. SW coverage: resolved. `e2e/sw.spec.ts` waits for control, asserts index, main JS, main CSS and manifest are cached, fetches `/api/v1/health` and `/__fake/state` and asserts no cache entry contains `/api/` or `/__fake/`, reloads offline and expects `mobile-header` and `tab-bar`. A second test asserts SW requests reach `context.on("request")` and are same-origin, which closes the allowlist gap. TEST-CONTRACT.md documents it.
2. Hero label contrast: resolved. `color: inherit` resolves to `var(--on-accent)` on the hero card. Residual 4.29:1 is the accent decision (Nit 1), correctly logged for Grant.

## Nits fixed
- Nit 2: `fake/static.mjs` now 404s paths with an extension.
- Nit 3: `/__fake/` non-GET requires `application/json` (415), `readJson` enforces it too; no CORS headers. Existing callers (`vite.config.ts`, `control.mjs`) unaffected.
- Nit 6: `EmptyState` now renders `<h1>`.

## Deferred (accepted, none blocks)
Nits 4, 5, 7, 8, 9, 10, 11 are listed in `reports/H1-build.md` with owners or triggers. Nit 1 goes to Grant via the Planner.

## Remaining notes (not must-fix)
- Lydia's SW test uses `waitForTimeout` (300/500 ms); acceptable, but flaky-prone on slow CI, so prefer a poll later.
- Confirm Lydia's full e2e run is green before merge.
