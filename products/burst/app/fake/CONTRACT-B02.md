<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B02 test contract (Lydia)

Tests: `src/model/b02-contract.test.ts`, `fake/b02-fake.test.ts`. The Coder builds to these names. Vitest must include `fake/**/*.test.ts` as well as `src/**/*.test.ts`.

## Exports
- `src/model/index.ts`: `DeviceSchema`, `AgentSchema`, `ScheduleSchema`, `RunSchema`, `RunEventSchema`, `OutputRefSchema`, `ConflictSchema`, `EventSchema` (zod), field names and enums exactly as SPEC "Data model". Extras: `Conflict.severity` is `info | warning | error`. Times are ISO-8601 UTC strings (`Z`, no offset).
- `fake/fixture.ts`: `export const fixture = { devices, agents, schedules, runs, runEvents, conflicts, events }`, all plain arrays of objects that parse with the schemas above.
- `fake/server.ts`: `export async function startFake(opts?): Promise<{ url: string; close(): Promise<void> | void }>`. `url` is `http://127.0.0.1:<port>` (no trailing slash needed). Port from `BURST_FAKE_PORT`, default 0.

## Fixture
- Agents: all 4 kinds; iron agents named Irileth, Lydia, Hrongar, Farengar; a netting-job whose name contains "backup"; a frag agent. Devices include kinds pc, server, cloud.
- Schedules: recurring (cron, tz America/Chicago), once (runAt), manual.
- Runs: every status (planned queued running succeeded failed cancelled skipped missed parked), at least 9 starting in 2026-12-14..20; at least 2 of one Chicago recurring schedule across 2027-03-14 (08:00Z split) in the DST week. A run's start is `startedAt ?? plannedStart`; its end is `endedAt` or start + the schedule's `expectedDurationMin`.
- Conflicts: at least 5 distinct `rule` values, severities info, warning and error all present. At least one overlap of two runs on different devices that is NOT in `conflicts`.
- Referential integrity: schedule/run agentId and deviceId, run scheduleId, conflict runIds, runEvent runId all resolve. `fixture.runs` includes at least one `running` run (used by the event tests).

## HTTP (all JSON, plain arrays, no `{ items }` wrapper)
- `/api/*` needs `Authorization: Bearer test-token`, else 401. `/__test/*` needs no token.
- `GET /api/devices | agents | schedules | runs | conflicts` return arrays; `/api/schedules/:id`, `/api/runs/:id` return one object; unknown id is 404.
- `GET /api/runs?from&to&agent&device&status`: agent/device are ids, status is the enum value; filters AND together; `from` inclusive, `to` exclusive, compared with the run's start. Unfiltered returns every run.
- `GET /api/occurrences?from&to&agent&device` returns an array of `{ scheduleId, agentId, deviceId, plannedStart, plannedEnd }` in [from, to), sorted, from `expandOccurrences` (B03); `agent`/`device` filter by id; 400 without `from` and `to`.
- `GET /api/runs/:id/log?tail=N` returns `text/plain`, the last N lines. A `log` RunEvent with payload `{ line }` appends `line`.
- `POST /api/run-events` takes a RunEvent `{ runId, seq, ts, type, payload }`; answers 2xx `{ applied: true }` the first time, `{ applied: false }` for a repeat of (runId, seq); invalid body is 400. A `status` event with payload `{ status }` sets the run status; a replayed older event does not undo a newer one.
- `POST /__test/reset` restores the fixture, the event ledger and the clock. `POST /__test/clock { now }` sets the clock (400 for a non-date); `GET /__test/clock` returns `{ now }`.
