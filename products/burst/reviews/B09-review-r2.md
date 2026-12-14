<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B09 review r2 (Farengar)

Scope: (a) part-1 fixes 9e7f26b against B09-review-r1.md; (b) part 2 in 49cb50f (client.conflicts, DataState.conflicts + visibleOf, conflict-badge / conflict-edge in Week/Day/Month, sidebar count/list/items, detail-conflicts in RunDetail, ISSUES 21-22).

## Verdict: PASS (0 must-fix)

## Checks (in products/burst/app)
- `pnpm test` 235/235, `pnpm lint` clean, `pnpm build` ok (check-no-dev-token ok), e2e with BURST_FAKE_PORT=4349 BURST_APP_PORT=1449: 54/54, including all 3 `b09-conflicts.spec.ts` tests.
- Lydia's tests unchanged: `src/model/b09-conflicts.test.ts` and `e2e/b09-conflicts.spec.ts` have no commits after d64348f. No test weakened.
- SPDX present on the new files (conflicts.ts, conflicts-extras.test.ts, review).
- Lane: part 2 touches the app only (views, sidebar, store, client, ISSUES, report); no Lydia files, no design-system edits.

## (a) Part-1 fixes
- r1 must-fix 1 fixed: `conflicts.ts:96-98` a `running` run with no `endedAt` now ends at `max(start + expected, now)`; `ctx.now` keeps it pure. `conflicts-extras.test.ts` covers it (Coder test file).
- Nit fixed: explicit `undefined` in `rules` no longer overwrites defaults (`conflicts.ts:82-83`).
- Nit fixed: device-concurrency > 1 now uses a sweep over start times with maximal sets (`conflicts.ts:108-132`); limit 1 keeps one conflict per pair. Tested.
- Fake `/api/conflicts` runs the engine over all runs and then filters by window, so the r1 nit about week-edge subsets is gone (`fake/server.ts:212-224`).

## (b) Part 2
- Ticket/SPEC: badge on every block in a conflict (Week, Day, Month), red-orange edge on the overlap window (Week/Day; info excluded, documented ISSUES 22), Conflicts list in the sidebar with count, click selects the run, detail panel lists the conflicts. All present.
- A9 / tokens: colours are `var(--status-signal)`, `--t3`, `--panel`, `--line`; no hex added. Small px sizes (6 px dot, 3 px edge) are layout, not colour.
- Accessibility: list items are real `<button>`s inside `<ul>/<li>`, keyboard-activatable, `aria-pressed`, global `:focus-visible` outline applies. Badge has `aria-label`/`title`; blocks' aria-label gains "N conflicts". Edge is `aria-hidden`.
- Data: `client.conflicts` zod-checks the response (`ConflictSchema.array()`); conflicts are loaded for `visibleOf` dates with the same Central window as runs; `conflictsByRun` is memoised on the list.
- Edge maths (`columns.tsx:33-46`) clips the conflict window to the drawn block and handles continuations (`b.cont`).

## Must-fix
None.

## Nits (no change required)
- `Sidebar.tsx:135`: the Conflicts list and count ignore the sidebar filters and scope (Local/Shared, hidden agents, statuses). A conflict of a hidden agent is listed, but its block is not drawn, so clicking it selects a run with no block and the detail panel shows nothing (`RunDetail` looks the run up in `viewBlocks`). Either filter the list by the same `applyFilters` or ask Grant whether the count means "all in range". Worth adding to ISSUES 22.
- `Sidebar.tsx:138-141`: run names come from `s.data.runs`; a conflict with a run outside the loaded range (the day before) falls back to the agent id or run id. Harmless.
- `sync.ts:49`: conflicts are not refreshed on live run updates (B08); stated in ISSUES 22.
- `columns.tsx:35`: `we < ws` is fine, a zero-width window gets a 2 px edge by the `Math.max(2, ...)`.
- ISSUES 21 repeats the text of row 12 from part 1 (the part-1 row numbering clashed with B04's row 12 after the merge); fine, but the old row 12 text appears twice in the file under different owners/tickets. Confirm no row was lost.
