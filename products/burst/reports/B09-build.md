<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B09 build report, part 1 (Hrongar, Burst Run 1)

Branch `burst/B09-conflicts` (B01–B03 and Lydia's B09 tests merged in; Lydia's tests unchanged). Part 1 = the rules engine and the fake endpoint. Part 2 (badges, red-orange overlap edge, Conflicts list) waits for B04's Week view.

## What was built
- `app/src/model/conflicts.ts` (exported by `model/index.ts`): `detectConflicts(runs, { devices, agents, schedules, personalEvents?, now, rules? }) -> Conflict[]`, pure (no clock, no I/O, input not mutated), sorted by window start, rule, id; ids `<rule>:<runIds joined by +>`. The 5 O7 rules with the B02 rule ids:
  - `device-concurrency` (warning, kind `overlap`): over 1 heavy (`iron`, `claude-code`) occupying run at once on one device; one conflict per overlapping pair, window = the overlap; touching ends do not overlap.
  - `account-budget` (warning, kind `usage-window`): per account (`run.account`, else the schedule's), 5 h tumbling windows, total run minutes strictly over 75 % of 180; window = first start to last end.
  - `branch-write` (error, kind `overlap`): two occupying runs on one `links.branch` overlapping in time.
  - `busy-or-business-hours` (info): one per run; over a personal event with `busy: true` (kind `personal-event`, window = overlap), else start inside 9:00 AM–9:00 PM Central (kind `business-hours`, window = the run), DST-aware via Intl.
  - `missed-or-overrun` (error): `missed` (window = planned start + expected) or `running` strictly past 2× expected (kind `overrun`, window start..now).
  - `DEFAULT_RULES` holds the limits; `rules` overrides any of them.
- `app/fake/server.ts`: `GET /api/conflicts?from&to` runs the same engine over the fake's current runs starting in `[from, to)` (both optional; bad date 400), with the fixture's devices, agents, schedules, events and the fake clock.
- `app/fake/fixture.ts`: `c-busy-1215` now matches the engine (kind `business-hours`, window 16:00–17:05Z); fixture events have no busy flag, so the busy-event branch cannot fire on fixture data. The other 4 fixture conflicts already equal the engine's output. On the fixture week the engine also finds 3 more business-hours infos (`r-1214-frag`, `r-1216-cc-once`, `r-1216-cc-queued`): 8 conflicts in all.
- `EventSchema` not changed: the engine types personal events as `Event & { busy?: boolean }` (ISSUES 9 stays a proposal).
- Coder unit tests `app/fake/conflicts-fake.test.ts` (4): endpoint equals the engine and parses; every fixture conflict found with the same kind, severity and window; window filter and 400; `rules` override.

## Commands and results
| Command | Result |
| --- | --- |
| `pnpm test` | 11 files, 156 tests passed (Lydia B09 unit: 35; Coder: 4 new) |
| `pnpm lint` | 0 problems |
| `pnpm build` | ok |
| `pnpm e2e e2e/b01-shell.spec.ts` | 8/8 passed; `e2e/b09-conflicts.spec.ts` not run (needs the part 2 UI) |

## Assumptions
ISSUES row 21 (A; was 12): account window 5 h, budget 180 min, strictly over 75 %; tumbling windows; occupying statuses; heavy kinds; default 15 min; which statuses get the business-hours info; fixture `c-busy-1215` changed to the engine's output.

## Questions for Grant
1. Claude account window and budget: keep 5 h and 180 run-minutes, or give the real budget per account?
2. Add `busy?: boolean` to `Event` (ISSUES 9) so the busy-event rule has data?
3. Should frag sessions and Netting jobs get the business-hours info, or only agent runs (`iron`, `claude-code`)?

## Round 2 (review r1 fixes, part 1, Hrongar)
- Must-fix 1: `src/model/conflicts.ts`: a `running` run with no `endedAt` now spans to `max(start + expected, now)` for every rule (device concurrency, branch write, busy event / business hours, account budget). Other statuses with no end keep `start + expected`. Farengar's example (x running 08:00Z, y 08:45-09:00Z, now 09:00Z) now gives `device-concurrency x+y`, `branch-write x+y` and `missed-or-overrun x`.
- Nit: `deviceConcurrency > 1` now reports each maximal set of runs live at the same instant with more than the limit (sweep over start times), window = their common span. Limit 1 keeps one conflict per overlapping pair (output unchanged).
- Nit: explicit `undefined` values in `rules` are dropped before merging, so they keep the default.
- Nit: fake `GET /api/conflicts` now runs the engine on all runs, then returns the conflicts whose window overlaps `[from, to)` (a zero-length window counts when inside it).
- Other r1 nits left for Grant (ISSUES 21).
- Tests: new `app/src/model/conflicts-extras.test.ts` (10); `app/fake/conflicts-fake.test.ts` first case updated to the new filter, plus 1 new window-crossing case. Lydia's file not touched.

| Command | Result |
| --- | --- |
| `pnpm test` | 12 files, 167 tests passed |
| `pnpm lint` | 0 problems |
| `pnpm build` | ok |

## Part 2 (badges, list, detail; Hrongar)
Merged `origin/burst/B06-sidebar` (burst/run with B01–B05, B07, B11 plus B06). Conflicts: `app/fake/server.ts` imports (kept B06's `INTEGRATION_SCHEMAS`/`IntegrationPath` and the B09 `detectConflicts`; all routes kept), `ISSUES.md` (B06 rows 1–17 kept; the B09 row 12 is now row 21; references in `conflicts.ts` and this report updated; reviews left as written). `model/index.ts` merged clean.

- Data: `Client.conflicts({ from, to })` (zod `ConflictSchema.array()`); `DataState.conflicts`; `startSync` loads them with the runs for `visibleOf(state)` (the shown dates), reloading when the view range changes.
- `conflictsByRun(state)` (memoised): run id → conflicts. Week and Day blocks carry `conflict-badge` and a red-orange `conflict-edge` (`--status-signal`) over each warning/error overlap window; Month blocks carry the badge.
- Sidebar: `conflicts-count` shows the real count; `conflicts-list` with one `conflict-item[data-rule][data-severity][data-conflict-id]` per conflict (rule words, start, agents); click sets `selectedRunId` to the conflict's first run.
- Run detail: "Conflicts" section (`detail-conflicts`, `detail-conflict[data-rule]`) lists the conflicts the selected run is part of (SPEC).
- Hook unchanged (Lydia's store test pins the snapshot's keys).
- ISSUES 22 (A): the UI choices.

| Command | Result |
| --- | --- |
| `pnpm test` | 21 files, 235 tests passed |
| `pnpm lint` | 0 problems |
| `pnpm build` | ok (check-no-dev-token ok) |
| `pnpm e2e` (fake 4339, app 1439) | 54 passed (b09-conflicts 3/3); first run had 1 flake in b01 hook test ("execution context destroyed", page navigation on first load), passed on rerun |
| `xvfb-run -a pnpm e2e:electron` | 3 passed |
