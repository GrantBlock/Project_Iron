# B04 review r2 (Farengar)

**Verdict: PASS**

Reviewed d44b6ce against r1, in `products/burst/app` (BURST_FAKE_PORT=4328 BURST_APP_PORT=1428): `pnpm test` 141 passed (13 files), `pnpm lint` clean, `pnpm build` ok, `pnpm e2e` 19 passed.

## r1 must-fix: resolved
- `grep -rl test-token dist dist-electron` finds nothing after `pnpm build`. The build also runs `check-no-dev-token` (ok, 5 files), so the check is automated. The token now exists in source only behind `import.meta.env.DEV` in `src/data/config.ts`.

## Merge check
- `git diff origin/burst/run -- app/fake app/src/model hooks` shows only `export` added to `localParts` and `zonedToUtc` in `src/model/occurrences.ts`. No fake, hook or other model behaviour changed.

## Logged for later (A), not blocking
- Run crossing local midnight shows no continuation on the next day (B05).
- DST-change days: block heights after the change are off by one hour.
- Remaining r1 CSS nits (stray `#FFFFFF`, fallback hexes for status colours) are not must-fix.
