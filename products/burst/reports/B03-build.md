<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B03 build report (Hrongar, Burst Run 1)

Branch `burst/B03-occurrences` (B01 + B02 merged; Lydia's `app/src/model/b03-occurrences.test.ts` unchanged).

## What was built
- `app/src/model/occurrences.ts` (exported by `model/index.ts`):
  - `expandOccurrences(schedules, { from, to })`: window [from, to), sorted by plannedStart (then scheduleId), `plannedEnd = plannedStart + expectedDurationMin`. Cron (5 fields: lists, ranges, steps, `*`; day-of-month/day-of-week OR rule) and RRULE without DTSTART (BYHOUR/BYMINUTE are local time) expand by walking local calendar days in the schedule's IANA `tz` and converting each local wall time to UTC with `Intl`, so DST keeps local time (4:44 AM Central: 10:44Z before, 09:44Z after 2027-03-14). `once` → its `runAt` if in window; `manual` → none.
  - `mergeRuns(occurrences, runs, now, { graceMin = 15 })`: match by scheduleId + plannedStart instant → the run (copy; `parked`, `running` etc. kept); else `missed` when start + grace < now (strict), else `planned`. Pure, no input mutation.
  - `describeSchedule`: "Daily 4:44 AM Central", "Weekly Mon 9:00 AM Central", "Once Wed, Dec 16, 2026, 9:00 AM Central", "Manual".
  - `nextOccurrences(schedule, now, count)`: strictly after now; widens its look-ahead up to about 2 years.
- Fake: `GET /api/occurrences?from&to&agent&device` serves `expandOccurrences(fixture.schedules, …)` filtered by agent/device id (same code as the app); 400 without from/to. `pnpm fake` (node --experimental-strip-types) still runs; imports end in `.ts`.
- Dependency choice: in-house over `Intl`, no `cron-parser`/`rrule`/`date-fns-tz` installed (PLAN "Dependencies", dated Coder line).
- Coder unit tests `app/src/model/occurrences-extras.test.ts` (7): fall-back repeat, spring-forward gap, cron lists/ranges/steps/weekdays, Europe/London DST, words, far look-ahead, fake endpoint filter and 400.

## Commands and results
| Command | Result |
| --- | --- |
| `pnpm install` | ok (no new deps) |
| `pnpm test` | 8 files, 88 passed (Lydia B03: 24; Lydia B02: 44; Lydia B01: 6; Coder: 7 new + 7 earlier) |
| `pnpm lint` | 0 problems |
| `pnpm build` | ok |
| `pnpm e2e` | 8/8 passed |
| `pnpm fake` | starts; `/api/occurrences?…&agent=lydia` returns the 10:44Z Lydia occurrence |

## Assumptions
ISSUES row 10 (A): paused schedules expand; RRULE INTERVAL/COUNT/UNTIL ignored; DST gap/repeat handling; mergeRuns output is one item per occurrence; 400 without a window.

## Questions for Grant
1. Should paused schedules produce occurrences (shown greyed) or none?
2. Should runs with no planned occurrence (manual, retry) be merged into the same list, or kept separate as now?
