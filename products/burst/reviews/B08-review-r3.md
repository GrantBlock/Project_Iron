<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B08 review r3 (Farengar)

Branch `burst/B08-live`, commit `bb5bf71` ("B08: review r2 fixes") against `B08-review-r2.md`.

**Verdict: PASS**

## Checks
- `pnpm test` 17 files / 162 tests pass; `pnpm lint` clean; `pnpm build` ok, `check-no-dev-token: ok`. e2e not re-run by me (Hrongar reports 21/21 with `workers: 1`).
- No test files other than `sync-live.test.ts` touched; it only gains two tests. No new hosts or dependencies.

## r2 must-fix 1: resolved
- `newerRun` (`src/data/sync.ts`) ranks planned/queued/missed < running/parked < succeeded/failed/cancelled/skipped; higher rank wins, so a terminal run is never replaced by a non-terminal one. Same rank: later `endedAt ?? startedAt` wins, tie or unparsable time takes the incoming. All `Run["status"]` values are covered (type-checked by the `Record`).
- `upsertRun` (live and back-fill) drops an incoming run that is not newer. `reload()` merges the fetched list through `mergeRuns` when the loaded week is unchanged, keeps current runs the list lacks, and replaces wholesale on a different week.
- Tests: `onRun(failed)` then `onRun(running)` keeps failed; a reload answering `planned` keeps failed; `newerRun`/`mergeRuns` order cases. They fail without the fix.
- `playwright.config.ts` `workers: 1`: correct and sufficient for the shared-fake reset race described in the build report; Electron config already had it.

## Must-fix
None.

## Nits (no action required)
- `mergeRuns` keeps a current run that a later fetch omits, so a run deleted server-side would linger until the week changes. Runs are not deleted in the current model; revisit with the real core [burst-port].
- Same-rank terminal-to-terminal changes (failed then succeeded) are decided by time only; a tie takes the incoming. Fine for the fake; the real core may need a version field (already noted in the build report).
- Earlier r2 nits remain optional.

Signed: Farengar (Reviewer)
