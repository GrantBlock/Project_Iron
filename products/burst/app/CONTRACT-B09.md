<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B09 test contract (Lydia)

Tests: `src/model/b09-conflicts.test.ts` (unit), `e2e/b09-conflicts.spec.ts` (browser, fake via `BURST_FAKE_URL`, token `test-token`; B04 query params `week`, `now`). Vitest must include `fake/**` imports (`../../fake/fixture` from B02).

## API
`src/model/conflicts.ts`: `detectConflicts(runs, { devices, agents, schedules, personalEvents?, now, rules? }) -> Conflict[]`. Pure: no mutation, no clock, no I/O. `now` is an ISO-8601 UTC string. Returns B02 `Conflict` objects: `{ id, kind, runIds, window: { start, end }, rule, severity }`.

## Rule ids and severity (exactly the B02 fixture's, per Planner 2026-12-14)
| rule | severity |
| --- | --- |
| `device-concurrency` | warning |
| `account-budget` | warning |
| `branch-write` | error |
| `busy-or-business-hours` | info |
| `missed-or-overrun` | error |

## Semantics the tests pin (A = assumption, for Grant to confirm)
- Run time = `startedAt ?? plannedStart`; end = `endedAt` or start + schedule `expectedDurationMin` (default 15 min).
- Occupying statuses for device/branch/account: running, succeeded, failed, parked (A). queued, planned, cancelled, skipped, missed do not occupy.
- device-concurrency: more than 1 heavy run (agent kind `iron` or `claude-code`; `netting-job`/`frag` are light) overlapping in time on one device. Touching ends do not overlap. window = the overlap.
- account-budget (A): runs with the same `account` whose starts fall in one 5 h window (opened by the earliest unflagged run) with total duration over 75 % of a 180 min budget (over 135 min; 135 is not over). `rules` may override. runIds = the runs in that window.
- branch-write: two occupying runs with the same `links.branch` overlapping in time.
- busy-or-business-hours: run start inside 9:00 AM to 9:00 PM America/Chicago (9:00:00 in, 9:00 PM out, DST-aware), or run overlapping a personal event with `busy: true` (A, ISSUES 9 proposes `busy?: boolean`; fixture events have no `busy`). Planned runs count too.
- missed-or-overrun: status `missed`; or status `running` with `now - start` strictly over 2x expected duration.
- Fixture week 2026-12-14..20 (Central), `now` = FIXTURE_NOW: every `fixture.conflicts` entry is found (same rule, its runIds contained, same severity; device window equal); extra business-hours infos on other fixture runs are allowed; a different-device overlap (no fixture conflict) is flagged by none; a `queued` run is not in a device-concurrency conflict.

## Browser
| id | element |
| --- | --- |
| `conflict-badge` | inside each `block` that is in a conflict; none in other blocks |
| `conflicts-list` | sidebar container |
| `conflict-item` + `data-rule` | one per conflict of the visible week; count equals `GET /api/conflicts?from=2026-12-14T06:00:00Z&to=2026-12-21T06:00:00Z` (so the fake and the app use the same engine) |

Clicking an item sets `state().selectedRunId` to one of the conflict's runIds (null before any click).
