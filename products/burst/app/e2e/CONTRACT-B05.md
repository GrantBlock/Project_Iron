<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B05 test contract (Lydia)

Test: `e2e/b05-views.spec.ts` (browser, fake via `BURST_FAKE_URL`, token `test-token`). Builds on B01/B04 contracts (`now`, `day-col`, `hour-row`, `block`, `now-line`, `view-*`). Viewport 1440x1000, desktop only (phone pass is the 5am check).

## Query params (added)
| param | meaning |
| --- | --- |
| `view=day\|week\|month` | opens that view |
| `date=YYYY-MM-DD` | Central date: the Day shown, or the month containing it (Month). Tests also pass `now=` |

## Test ids
| id | element |
| --- | --- |
| `lanes-off`, `lanes-agent`, `lanes-device` | lane switch buttons (B01 TEST-CONTRACT names no lanes ids, so these are the contract) |
| `lane` + `data-lane-id` | one column per agent id (Agent) or device id (Device) present in the visible window; none when Off |
| `month-cell` + `data-date` | one per date of a Mon-start grid of whole weeks (28+ cells, multiple of 7, first = Monday, last = Sunday, contiguous) covering the month |
| `month-count` + `data-status` | inside a cell; text contains the number of fixture runs of that status starting that Central day. Absent or `0` when none |
| `block` in a cell | at most 3 per cell; on a day with more, exactly 3, the earliest by start |

## Behaviour
- Day: one `day-col` with `data-date`; only blocks whose start Central date matches; 24 `hour-row`s of equal height; block top/height as B04; `now-line` only on the date of `now`.
- `view-day` after a week load (or from Month) shows `state().date`: the Central date of `now` when it is in the loaded week (A), else the week's Monday.
- Month cell click → `state().view === "day"`, `state().date` = the cell's date, Day shows that date.
- Lanes (Day and Week): lane ids are agent ids / device ids (not names); the distinct `data-lane-id` set equals the ids of runs in the visible window; every block lies horizontally inside a lane with its own id (Week may nest lanes per day, so several lane elements may share an id). Overlapping runs on one lane have non-overlapping x ranges.

## Hook additions to `state()`
`view`, `lanes` (`off|agent|device`), `date: "YYYY-MM-DD"` (Central; the Day shown or the month's anchor date).

## Fixture assumptions
B02 fake: `/api/occurrences` is `[]`, so blocks = runs. The test picks the busiest December day, and the same-device overlap (server-pc, Mon 2026-12-14), by property.
