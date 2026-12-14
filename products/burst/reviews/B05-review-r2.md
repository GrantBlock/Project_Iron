# B05 review r2 (Farengar)

**Verdict: PASS**

Reviewed e0e2f7b ("B05: review r1 fixes") against `B05-review-r1.md`. Checks in `products/burst/app`: `pnpm test` 147 passed, `pnpm lint` clean, `pnpm build` ok (dev-token check ok). e2e not re-run (no e2e files changed in e0e2f7b).

## r1 must-fix: resolved
- Midnight continuation on Mondays: `rangeOf` now loads the day before (Day: `[date-1, date]`, Week: `[week-1, week+6]`), and `buildBlocks` emits a `cont` block on every shown day after the start day that the block still covers, including when the start day is not shown. `dayBlocks` is now `blocksOf(s,[s.date])`. The new test (Sunday 23:30 to Monday 00:30 Central, viewed on Monday in Day and Week) checks one continued block (minute 0, 30 min) and that `snapshot().blocks` is `{}`.
- Blocks over 24 h: continued on every shown day (new test, 4 days).

## r1 nits: addressed
- Month cell `aria-label` is now "Open Mon Dec 14, 2 succeeded, 1 failed".
- Redundant `weekOf` removed; `open` uses `viewPatch`.
- Month skips lane layout (`layout: false`, included in the memo key).

## Notes (no action)
- Day now loads 2 days instead of the whole week, so prev/next reloads. Fine.
- A block starting more than one day before the loaded window and still running is not shown; it needs a run over 24 h across the window start. Unlikely, noting only.
