<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B07 test contract (Lydia)

Test: `e2e/b07-detail.spec.ts` (browser e2e). Depends on the B04 contract (`CONTRACT-B04.md`: `week`, `now` query params, `block` test ids, `state().selectedRunId`). Env `BURST_FAKE_URL`, token `test-token`. Tests open `/?week=2026-12-14&now=2026-12-16T15:00:00Z`, `POST /__test/reset` in beforeEach, and pick runs by property (failed iron run of the week, preferring one with a schedule, outputs, sessionRef, links and summary; a non-iron run).

## Test ids (inside `run-detail`, which appears after a block click)
| id | content |
| --- | --- |
| `run-detail` | the right panel |
| `detail-agent` | agent name (role may follow) |
| `detail-status` | status chip, `data-status` = run status, text contains the status word |
| `detail-planned`, `detail-actual` | `plannedStart`, `startedAt` in Central, text contains the clock time (hour with or without leading zero, 12 or 24 hour), e.g. "4:44" |
| `detail-duration` | duration; contains `Nm` (under 60 min) or `Nh` (60 min and over), N floor or round of the minutes |
| `detail-device` | device name |
| `detail-trigger` | the trigger value (schedule, manual, retry, wake), case-insensitive |
| `detail-schedule` | schedule in words; for recurring it names the cadence (daily, weekly, every, a weekday) and "Central" |
| `detail-next` | a list; exactly 5 `li`, all different |
| `detail-log` | the log tail; contains the last 3 non-empty lines of `GET /api/runs/:id/log?tail=200` |
| `detail-output` | one per `outputs` entry (repeated id), each contains "Open in Jolt" and the joltPath's file name; "Open in Jolt" is clickable text inside it |
| `detail-summary` | summary section, contains `send-distill` |
| `open-shatter`, `send-distill` | buttons |
| `detail-github` | container of `<a>` links, one per set key of `links` (issue, pullRequest, branch), only for `iron` runs; every github.com href in the panel matches `https://github.com/grantblock/project_iron...`. Non-iron: no github.com link |

## Fake calls
`GET ${BURST_FAKE_URL}/__test/calls` returns `[{ path, body }]` (body an object or a JSON string). Empty after reset and after selecting a run. One click makes exactly one call:
- Open in Jolt -> `/api/integrations/jolt/open` `{ joltPath }`, the first output's path
- `open-shatter` -> `/api/integrations/shatter/open` `{ sessionRef }`
- `send-distill` -> `/api/integrations/distill/append` `{ runId, summary }`, summary non-empty (contains `run.summary` if present)

## Fixture needs (reported as test failures if missing)
A failed iron run in 2026-12-14..20 (Central); a run in the week with outputs; one with sessionRef; an iron run with links; a non-iron run; the failed run has a schedule and log lines.
