<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B10 build report (Hrongar, Burst Run 1)

Branch `burst/B10-personal` (B01–B04 + B11; Lydia's `app/e2e/b10-personal.spec.ts`, `app/fake/b10-dav.test.ts` and `CONTRACT-B10.md` unchanged).

## What was built
- **Fake CalDAV** `app/fake/dav.ts`: `REPORT` on any path under `/dav/` → 207 `application/xml` multistatus, one `response` per fixture event (Dentist timed UTC, Holiday party `VALUE=DATE` all-day, Piano lesson `TZID=America/Chicago` weekly Thursday with a VTIMEZONE); Bearer `test-token` (else 401); other methods 405. `fake/server.ts`: 3-line hook (`handleDav`, CORS allows `REPORT` and the `Depth` header).
- **Client + parser** `app/src/data/caldav.ts` (hand-written, no `tsdav`, see ISSUES 20): `fetchCalendar` (REPORT calendar-query, Bearer), `calendarDataOf` (multistatus, escaped or CDATA), `parseICalendar` (unfolding, params, UTC / TZID / floating, `VALUE=DATE`, DTEND or DURATION, RRULE DAILY/WEEKLY with INTERVAL/BYDAY/COUNT/UNTIL, EXDATE; nested VALARM/VTIMEZONE skipped; zod `EventSchema`), `expandEvents(events, dates)` → instances by Central date, minute and length, using B03's `zonedToUtc`/`localParts` via `time.ts` so the wall clock holds across DST.
- **Events layer** `app/src/events/`: `store.ts` (own small store: calendars, events, hidden set; separate from the shell store so blocks and `state().blocks` never change), `EventsLayer.tsx` (`useWeekEvents`, `DayEvents`: `data-testid="event"` divs, not buttons, no run id), `CalendarToggles.tsx` (sidebar "Calendars", `calendar-toggle[data-calendar-id]`, `aria-pressed`), `events.css` (tokens only, behind blocks).
- **Minimal hooks**: `WeekView.tsx` +3 lines (`<DayEvents>` in each `day-col`), `App.tsx` +2 (`<CalendarToggles />` under Where), `main.tsx` +4 (`eventsStore.load(cfg)`). CSP unchanged: `/dav/` is on the same loopback Netting origin already in `connect-src`.
- Docs: `app/reference/HOOK.md` (events section), ISSUES row 20.

## Commands and results
| Command | Result |
| --- | --- |
| `pnpm test` | 15 files, 151 passed (Lydia `b10-dav.test.ts` 4; new Coder `src/data/caldav.test.ts` 6) |
| `pnpm lint` | 0 problems |
| `pnpm build` | ok (check-no-dev-token ok) |
| `BURST_FAKE_PORT=4340 BURST_APP_PORT=1440 pnpm e2e` | 26/26 passed (B10: 7, B04: 11, B01: 8) |
| `xvfb-run -a pnpm e2e:electron` | 1/1 passed |

## Assumptions
See ISSUES row 20 (A). No test needed changing; no new dependency.

## Merge notes
B06 (left sidebar, `src/sidebar/*`) may move `<CalendarToggles />` into its sidebar; B05/B07/B08 touch `WeekView.tsx`/`App.tsx`/`main.tsx` near the same lines — each B10 hook is one marked line.

## Round 2 (Hrongar, review r1 fixes)
- Must-fix 1: `unescapeText` is one pass over `\\ \n \N \, \;`; `C:\\new\, x` now reads `C:\new, x` (test).
- Must-fix 2: a `Z` DTSTART without TZID keeps `tz: "UTC"`, so it recurs at a fixed UTC time; weekly 15:00Z shows 9:00 CST before and 10:00 CDT after 2026-03-08 (test).
- Nit: the name/value colon is found with one linear scan outside quotes (test with a 120k-char quoted param line).
- Nit: nested components (VALARM etc.) use a depth counter, and `END:VEVENT` always closes the event, so events after an unclosed VALARM are kept (test).
- Nit: RRULE expansion jumps ahead by whole intervals to just before the window, counting skipped occurrences for COUNT (DAILY without BYDAY and WEEKLY exactly; (A) DAILY with BYDAY and COUNT still steps from DTSTART under `MAX_STEPS`). A daily event from 1950 now shows in Dec 2026 (test).
- Nit: all-day instances loop only over the days inside the window (DTEND 9999-12-31 is cheap, test).
- Nit: `status: "error"` shows a small "Calendar unavailable" line under Calendars (`data-testid="calendar-status"`, test via server render; `useEvents` got a server snapshot).
- Nit: `.event` font-size uses `var(--label-size)`; `line-height: 13px` and `1px` insets have no token and match `.block`.
- Lydia's files unchanged.

| Command | Result |
| --- | --- |
| `pnpm test` | 15 files, 157 passed (caldav.test.ts 12) |
| `pnpm lint` | 0 problems |
| `pnpm build` | ok (check-no-dev-token ok) |
| `BURST_FAKE_PORT=4340 BURST_APP_PORT=1440 pnpm e2e` | 26/26 passed |
