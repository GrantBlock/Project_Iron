<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B09 review r1, part 1 (Farengar)

Scope: `git diff b0c51ea..HEAD -- products/burst` (conflicts.ts, fake server route, fixture change, conflicts-fake.test.ts, ISSUES 12, B09-build.md). Part 2 (badges, list) not built; `e2e/b09-conflicts.spec.ts` failing is expected and not flagged.

## Verdict: CHANGES REQUESTED (1 must-fix)

## Checks that pass
- `pnpm test` 156/156, `pnpm lint` clean, `pnpm build` ok (run in `products/burst/app`).
- Lydia's `src/model/b09-conflicts.test.ts` has no changes since d64348f. No tests weakened.
- SPDX headers present on all new files.
- All 5 O7 rules present with the B02 rule ids; defaults match O7 (1 heavy run per device, 75 % of budget per account window, 9:00 AM to 9:00 PM Central). The 5 h / 180 min budget is marked (A) in ISSUES 12 and open for Grant.
- Business hours: Intl with `America/Chicago`, `h23`, `% 24`; follows DST (CDT/CST) correctly. Interval is [start, end).
- Overlap math strict (`a.start < b.end && b.start < a.end`): touching ends are not overlaps. Account threshold strictly over 135 min. Overrun strictly over 2x.
- Pure: input not mutated (sorted copy), no clock (uses `ctx.now`), no I/O. The module-level Intl formatter cache is deterministic.
- Fake `GET /api/conflicts` uses the same engine; bad date gives 400.

## Must-fix
1. **A still-running run is treated as ended at start + expected, so overlaps with it are missed.** `src/model/conflicts.ts:91-93`: for a run with no `endedAt`, `end = start + expectedMin`, whatever its status. Rules 1 and 3 (and the busy check) then use that span. A `running` run past its expected time is still occupying the device and branch.
   Example (verified): run `x` iron, device d1, branch `b`, `status: running`, started 08:00Z, no schedule (default 15 min), now 09:00Z; run `y` iron, same device and branch, 08:45Z to 09:00Z. Output: only `missed-or-overrun x`. Expected also `device-concurrency x+y` (warning) and `branch-write x+y` (error). This is the typical case the overrun rule exists for, so the two most serious overlap conflicts vanish exactly when a run hangs.
   Fix: for `status === "running"` with no `endedAt`, `end = Math.max(start + expectedMin * 60_000, now)`. `now` is already in `ctx`, so purity is kept. Add a test for it (Coder test file, not Lydia's).

## Nits (no change required)
- `conflicts.ts:109`: `live.length < deviceConcurrency` with concurrency > 1 flags `a` when it overlaps N others even if those others never overlap each other (A long, B and C back to back = false "3 at once"). Default 1 is correct. A sweep over start/end events would be exact.
- `conflicts.ts:81`: `{ ...DEFAULT_RULES, ...ctx.rules }` lets an explicit `undefined` in `rules` overwrite a default (NaN math). Filter undefined values.
- `conflicts.ts:127-137`: tumbling windows can miss two runs 90 min apart if an earlier run opened the window between them. This matches Claude's fixed 5 h window and is documented in ISSUES 12; just confirm with Grant (his Question 1).
- `conflicts.ts:133`: parallel runs on one account count their minutes twice (sum of durations, not union). Acceptable if the budget is run-minutes; say so in ISSUES 12.
- `conflicts.ts:158`: business hours judged by run start only; a run starting 8:30 AM and lasting until 10 AM is not flagged. Documented (A); SPEC wording "inside business hours" is ambiguous.
- `conflicts.ts:151`: the info also applies to `netting-job` and `frag` runs while SPEC says "Agent run"; the report already asks Grant (Question 3).
- `server.ts` (conflicts route): filtering runs by start in [from, to) before the engine means an account window or overlap crossing the week edge is computed on a subset. Fine for Run 1; mention in the contract.
- Invalid ISO strings in a run give NaN spans that are silently dropped or compared false; harmless with zod-validated input.
- `fixture.ts`: changing `c-busy-1215` to match the engine is fine and recorded in ISSUES 12. No Lydia test asserts its `kind`.
