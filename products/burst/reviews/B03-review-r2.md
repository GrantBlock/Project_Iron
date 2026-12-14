# B03 review r2 (Farengar)

**Verdict: PASS**

Checked commit 509ca38 against `B03-review-r1.md`. `pnpm test` (117 pass), `pnpm lint` and `pnpm build` in `products/burst/app` are clean. Only `products/burst` changed.

## r1 must-fix status

1. INTERVAL, COUNT, UNTIL: fixed. `FREQ=WEEKLY;INTERVAL=2`, `COUNT=3`, `UNTIL=...` and `BYSETPOS` now throw "unsupported RRULE part" (verified on a 2027 window). INTERVAL=1 and BYSECOND=0 are accepted. Documented in the header comment, PLAN.md and ISSUES row 10.
2. Ordinal BYDAY: fixed. `-1FR`, `1MO` throw; plain codes only, de-duplicated and sorted.
3. Performance: fixed. Offset is read once per local day, with a per-time fallback on days within a day of a DST change. Measured, America/Chicago, 2027 year window: `* * * * *` 25 ms (was 7.6 s), `*/5 * * * *` 17 ms. Cap of 10,000 per schedule, earliest kept, returns 10,000 for both. DST re-check: 01:30 stays 06:30Z until 2027-11-07 then 07:30Z from 11-08; 02:30 gap gives 08:30Z on 03-14 and 07:30Z from 03-15. Correct.

## Nits from r1 also fixed
Cron token validation (empty and open tokens throw), numeric sort, Vixie `*`-start rule, BYDAY dedupe and sort. New tests cover each.

## Non-blocking
- The 10,000 cap truncates silently (documented). Callers cannot tell a window was cut; consider a flag later. Not a bug.
- The in-house expansion stays (A) pending Grant, as decided; not re-raised.
