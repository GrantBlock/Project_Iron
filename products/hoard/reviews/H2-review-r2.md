# H2 review r2 (final) — Farengar (Reviewer, Team A), 2026-12-14

Checked `git diff f047410..HEAD` (Hrongar's e23b347, `review-r1.test.ts`) and the r1 fixes list in `reports/H2-build.md`. No acceptance test (Lydia's) was edited. `pnpm lint` clean, `pnpm test` 202/202 (16 files). e2e not run (Lydia's suites).

**Verdict: PASS.**

## r1 must-fix status
1. SSE per-subscriber last id: fixed, tested (two subscribers, late subscriber starts live).
2. Poison pill: non-auth 4xx (not 408/425/429) becomes `rejected` (kept, persisted, skipped, queue drains, `rejectedCount`, `discard(id)`); 412 flagged `conflict`. Tested.
3. Upload the server forgot: restart with new generation keys, max 2, then `upload_lost`; fake stores only 2xx against idempotency keys. Tested.
4. Schemas required: `request` needs `schema` or explicit `as`; outbox and part answers zod-checked; HTML 200 keeps the item. Tested.
Should-fix 5 (408/425/429 retry, Retry-After) and 6 (`stop(); start()`) fixed and tested. Nits 7, 8, 10, 11 (index order), 12, 13, 15 done.

## Deferred (not blockers), for later tasks
- Nit 9: SSE `attempt` resets on open, so accept-then-close loops at 0.5-1 s. Conflicts with Lydia's `events.test.ts`; Planner/Tester to decide.
- Nit 14: fake log keeps the full `authorization` header (invented token; tests read it). Mask if a real token is ever used.
- Nit 11 (second half): bodies keyed by file id, not `id + etag`, so a changed file can be served stale. H5.
- Soak assertions (`applied >= 5`, `received >= 2`) still loose; Lydia's file.
- H8 owns the 412 conflict UI; H3/UI to show `rejected` items. HTTP-date `Retry-After` ignored (A).

## Questions for Grant
- Confirm rejected items stay visible until the user discards them (as built).
- Confirm a first SSE connect gets live events only.
