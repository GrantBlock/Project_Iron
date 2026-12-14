<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B05 build report (Hrongar, Burst Run 1)

Branch `burst/B05-day-month-lanes` (B01–B04 + B11; Lydia's `app/e2e/b05-views.spec.ts` and `CONTRACT-B05.md` unchanged).

## What was built
- **Day view** (`app/src/views/DayView.tsx`): one Central day, one `day-col[data-date]`, 24 equal `hour-row`s (48 px, 15-minute lines), `now-line` only on the date of `now`, B04 block rules (`buildBlocks` + `layoutSideBySide`), header with the day or, with Lanes on, the lane names.
- **Month view** (`app/src/views/MonthView.tsx`): Mon-start grid of whole weeks (`monthGrid`), `month-cell[data-date]`, `month-count[data-status]` per status present (✓ n · ✗ n · ⚠ n, then the others), the first 3 blocks by start (`block` chips) and "+n more"; click / Enter → Day of that date. Counts come from the same merged set (runs + predicted occurrences, ISSUES 13).
- **Lanes** (Day and Week): `app/src/views/columns.tsx` holds the shared `BlockView`, `HourRows` and `DayColumn`; with Lanes Agent/Device each day column holds one `lane[data-lane-id]` per agent/device id present in the view's window, blocks side by side within a lane (`layoutInLanes` in `data/blocks.ts`, copies, per day+lane). The B01 switch (`lanes-off|agent|device`) already set `state.lanes`; it now drives both views. Narrow lanes use a 1 px gap and thin borders so blocks stay inside.
- **Midnight continuation** (B04 nit): `buildBlocks` adds a `cont` block on the next shown day from 00:00 (`data-testid="block-continued"`, not counted, not in Month or lane ids). Day builds with the day before when it is loaded.
- **Store / URL / sync**: state `date`; data `loaded: {first,last}` (was `loadedWeek`); `rangeOf` (week, or month grid) drives `startSync` reloads; `blocksOf(s, dates)` memo, `weekBlocks`, `dayBlocks`, `viewPatch` (Week → Day/Month: now's date if in the week, else Monday); hook adds `date`, `blocks` counts the shown view. `?view=`, `?date=`, `?lanes=` parsed (`applyStart`). Header Today ‹ › step by day / week / month; range label per view.
- Tokens only (`shell.css` Lanes + Month sections). Docs: `app/reference/HOOK.md`, `app/CLAUDE.md`, ISSUES 15–16 (were 14–15 before the burst/run merge).

## Commands and results
| Command | Result |
| --- | --- |
| `pnpm test` | 14 files, 145 passed (new `src/data/b05-views.test.ts` 4; `data.test.ts` continuation check) |
| `pnpm lint` | 0 problems (with the ISSUES 15 override, since dropped) |
| `pnpm build` | ok incl. check-no-dev-token |
| `pnpm e2e` (BURST_FAKE_PORT=4335 BURST_APP_PORT=1435) | 35/35 passed (B05 16, B04 11, B01 8) |
| `xvfb-run -a pnpm e2e:electron` | 1/1 passed |

## Merge notes (B06 in parallel)
Changes outside the new view files: `App.tsx` (imports, `move`/`rangeLabel`, view switch via `viewPatch`, canvas switch), `store.ts` (`date`, `loaded`, `rangeOf`, `blocksOf`, `dayBlocks`, `viewPatch`, hook `date`), `url.ts` (`view`/`date`/`lanes`, `applyStart`), `main.tsx` (one line), `sync.ts` (range key), `WeekView.tsx` (now uses `columns.tsx`), `shell.css` (appended sections), `tsconfig.json` / `eslint.config.js` (ISSUES 15).

## Questions for Grant
1. ISSUES 16 (A): Week → Day opens today when it is in the shown week, else Monday; Month counts include the grey days of the neighbouring months. Keep?
2. Lanes in Week: every day shows all lanes of the week (empty ones too) so lanes line up across days. Keep, or only the lanes of that day?

## Round 2 (Hrongar, review r1 fixes)

- Must-fix 1: `rangeOf` now loads one extra local day before the range for Day (`[date-1, date]`) and Week (`[Mon-1, Sun]`); `loaded` matches what was fetched. `buildBlocks` continues a block on every shown day after its start day that it covers, also when the start day is not shown, so a Sunday 23:30 to Monday 00:30 Central run shows `block-continued` on Monday in Day and Week. Continuations stay uncounted.
- Unit test: that Sunday-night run viewed on Monday, Day and Week, counts `{}`; plus a block longer than 24 h continued on every day.
- Nits: Month cell `aria-label` is the long date plus counts ("Open Mon Dec 14, 2 succeeded, 1 failed"); redundant `weekOf` dropped (uses `viewPatch`); blocks longer than 24 h continue across every day; Month skips side-by-side layout (`layout: false`); Day loads only its day plus the day before.
- Checks: `pnpm test` 147 passed, `pnpm lint` clean, `pnpm build` ok (dev-token check ok), `pnpm e2e` 35 passed (ports 4335/1435), `xvfb-run -a pnpm e2e:electron` 1 passed. Lydia's tests untouched.
