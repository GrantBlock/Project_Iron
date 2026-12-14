<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B10 test contract (Lydia)

Tests: `e2e/b10-personal.spec.ts` (browser e2e), `fake/b10-dav.test.ts` (Vitest, node). Env `BURST_FAKE_URL`, token `test-token`. Viewport 1440x1000. The Coder builds to these names and fixture.

## Fake CalDAV fixture (`/dav/`)
- `REPORT` on any path under `/dav/` (tests use `/dav/calendars/test/personal/`) with a `calendar-query` body: no `Authorization: Bearer test-token` (or wrong token) -> 401. With it -> `207`, `Content-Type` XML, a `multistatus` with one `response` per event, each with `calendar-data` holding one valid VCALENDAR (`VERSION:2.0`, `PRODID`, `VEVENT` with `UID`, `DTSTAMP`, `DTSTART`, `SUMMARY`). Unique UIDs. `/api/*` still needs the token.
- Calendar: id `personal`, name "Personal", href `/dav/calendars/test/personal/`. (Discovery PROPFIND is the Coder's choice; the tests only need REPORT, and the app may be configured with the calendar href.)
- Events (all in or around the week 2026-12-14, America/Chicago, CST = UTC-6):

| UID | SUMMARY | When |
| --- | --- | --- |
| `b10-dentist` | Dentist | Mon 2026-12-14 09:00-10:00 Central (`DTSTART:20261214T150000Z`, `DTEND:20261214T160000Z`) |
| `b10-party` | Holiday party | all-day Wed 2026-12-16 (`DTSTART;VALUE=DATE:20261216`, `DTEND;VALUE=DATE:20261217`) |
| `b10-piano` | Piano lesson | weekly Thursday 18:30-19:30 Central, `DTSTART;TZID=America/Chicago:20261203T183000`, `RRULE:FREQ=WEEKLY;BYDAY=TH`: occurs 2026-12-17 and 2026-12-24 (and earlier/later) |

## App (Week, `/?week=2026-12-14&now=2026-12-16T15:00:00Z`)
| id | element |
| --- | --- |
| `event` + `data-event-id`, `data-date="YYYY-MM-DD"` | one per event instance shown in the week. `data-event-id` is the UID; for a recurring event's instance `UID@YYYY-MM-DD` (Central date), so `b10-piano@2026-12-17`. Title text visible inside. Never carries `data-testid="block"`, never inside a `block`, and does not change `state().blocks`. |
| `event` with `data-all-day="true"` | the all-day event; lies within its `day-col` x range (placed in an all-day strip or the column top; vertical position not tested) |
| timed `event` | top = `hour-row(h)`.top + minute/60 * row.height (tolerance 2 px), inside its `day-col`; height = duration at the row scale |
| `calendar-toggle` + `data-calendar-id` | sidebar "Calendars" section, one per calendar (here `personal`). Click toggles the layer: off hides (count 0 or not visible) every event of that calendar, on shows them again, with no page reload and no new `REPORT` required. |

- The app calls `REPORT` against `BURST_FAKE_URL/dav/` with `Authorization: Bearer test-token` (the test checks a REPORT request was sent).
- Runs and blocks are unaffected by events and by the toggle (block count and `state().blocks` unchanged).
