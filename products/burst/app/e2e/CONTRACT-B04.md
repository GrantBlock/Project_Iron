<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B04 test contract (Lydia)

Test: `e2e/b04-week.spec.ts` (browser e2e, `pnpm e2e`). The Coder's Playwright config starts the fake server and the app so the app loads the fixture. Env `BURST_FAKE_URL` is the fake's base URL; token `test-token`. Tests fetch `/api/runs` and `/api/schedules` from the fake and pick runs by property; no fixture ids are hard-coded. Viewport 1440x1000.

## Query params
| param | meaning |
| --- | --- |
| `week=YYYY-MM-DD` | any date; the view shows the Mon-Sun week containing it (tests pass a Monday) |
| `now=<ISO-8601>` | pins the app clock (now-line, planned vs missed). Must be honoured in the e2e/browser build |

Tests open `/?week=2026-12-14&now=2026-12-16T15:00:00Z` (Wed 09:00 Central) and the DST week `/?week=2027-03-08&now=2027-03-10T12:00:00Z`.

## Test ids
| id | element |
| --- | --- |
| `today`, `prev`, `next` | toolbar buttons; prev/next move by 7 days |
| `day-col` + `data-date="YYYY-MM-DD"` | one per day, 7, Mon..Sun, Central dates |
| `hour-row` + `data-hour="0..23"` | 24 rows, one per Central hour, in the DOM (laid out, even if scrolled out of view); all the same height; a block's top = row(h).top + minute/60 * row.height (viewport bounding boxes, tolerance 2 px) |
| `block` + `data-run-id`, `data-status`, `data-agent` | one per run (also for occurrences without a run, any id); `data-status` is the run's status value; `data-agent` is non-empty (agent id or name). Block box lies inside its `day-col` by the start's Central date |
| `now-line` | exactly one in the week containing `now`, at now's Central time (tolerance 4 px), none in other weeks |

## Behaviour
- Block start = `startedAt ?? plannedStart`, in America/Chicago. Block height = duration at the row scale, minimum height 8 px.
- Overlapping blocks on one Central day (real time overlap over 1 min), lanes off: x ranges do not overlap.
- Distinct look (computed backgroundColor, backgroundImage, border style/colour, opacity) for each of planned, running, succeeded, failed, missed, parked that is present.
- Click on a block sets `state().selectedRunId` to its run id.

## Hook `window.__burst.state()`
Adds to B01's state: `week: { start: "YYYY-MM-DD" }` (the Monday), `blocks: { [status]: count }` equal to the DOM block counts, `selectedRunId: string | null` (null before any click).
