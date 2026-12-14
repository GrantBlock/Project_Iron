# B05 review r1 (Farengar)

**Verdict: CHANGES REQUESTED** (one real bug, edge case; everything else passes)

Checks run in `products/burst/app` (BURST_FAKE_PORT=4345 BURST_APP_PORT=1445) at c23caf4 plus the Planner-approved test commits: `pnpm test` 145 passed, `pnpm lint` clean, `pnpm build` ok (dev-token check ok), `pnpm e2e` 35 passed. `e2e/b05-views.spec.ts` changed after 33c320d only by 9a67006 and 5a3d930 (both Planner-approved). SPDX headers present on all new source files. Lane: only `products/burst` changed. Tokens only: no literal colours in the B05 CSS (month, lane rules use `var(--...)`).

## Must-fix
1. **Midnight continuation is lost on Mondays (Day and Week).** `src/shell/store.ts` `dayBlocks`: the previous day is added only when `covers(s.data,[prev])`, but Day and Week load only the week `[Mon, Sun]` (`rangeOf`, `src/shell/store.ts`; `src/data/sync.ts` `reload`). On a Monday, Sunday is not loaded, so a run that started Sunday night and crosses local midnight shows no `block-continued` on Monday, and a run is silently missing from that day. The same holds for Week's Monday column (`weekBlocks` uses only the week's dates). Fix: load one extra local day before the range, and for Day and Week pass `first = addDays(week, -1)` to `windowOf` (keep `loaded` honest), or fetch runs overlapping the window start. Add a test for a Sunday 23:30 to Monday 00:30 run viewed on Monday.

## Nits
- `src/views/MonthView.tsx` (cell `aria-label={`Open ${d}`}`): `role="button"` plus `aria-label` replaces the cell content for screen readers, so counts and blocks are not announced. Use a label such as `Open Mon Dec 14, 2 succeeded, 1 failed` (the words are already in `STATUS_WORD`) and show the long date, not ISO. Keyboard itself is fine: `tabIndex=0`, Enter and Space open, `:focus-visible` outline from `.app :focus-visible`.
- `MonthView.tsx` `open`: `week: dates.length ? weekOf(...) : s.week` is redundant; `viewPatch`/`mondayOf(date)` gives the same value. A cell outside the month (grey, `.other`) opens Day of that date but the Month anchor is not kept; fine, just noting it is consistent.
- `src/data/blocks.ts` `buildBlocks`: a block longer than 24 hours gets one continuation only (the day after); later days stay empty. Unlikely, note it.
- Month `buildBlocks` runs `layoutSideBySide` for all 35-42 dates even though Month does not use the lanes; harmless at fixture size (blocks are memoised on `data`), but cheap to skip with an option if the grid grows.
- `sync.ts`: Day loads the whole week although it shows one day. Good for prev/next without reloads; leave it, and the fix above makes it more useful.

## Checked, no finding
- Central/DST: `monthGrid` and `addMonths` use UTC calendar arithmetic; `windowOf` uses local midnights of `first` and `last+1`, so the grid across 2027-03-14 and 2026-11-01 keeps whole local days; hour rows stay 24 equal rows (A). Month counts use the same merged set as Week and Day (`blocksOf`, `mergeAll`), memoised on the data object; one fetch pair (runs + occurrences) per month grid, newest request wins (`seq`).
- A2/A3: Day shows only that day (continuations have their own test id and are not counted), Month cells have counts and the first 3 blocks, a cell click opens Day with `week` set, `state().view/lanes/date` present; Lanes Off/Agent/Device, one lane per id present, side by side within a lane.
