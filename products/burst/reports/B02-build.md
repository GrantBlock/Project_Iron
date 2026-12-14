<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B02 build report (Hrongar, Burst Run 1)

Branch `burst/B02-contract` (B01 scaffold merged in, Lydia's B02 tests unchanged).

## What was built
- `app/src/model/schemas.ts` (exported by `index.ts`): zod schemas and types for Device, Agent, Schedule, Run, RunEvent, OutputRef, Event, Conflict (SPEC "Data model" field names and enums), plus `OccurrenceSchema` for B03 and the enum schemas. Times: ISO-8601 UTC with `Z` only; `tz` must be a zone `Intl` accepts. `Conflict.severity` is `info | warning | error`.
- `app/fake/fixture.ts`: invented data; devices `[server-pc]` (server), `[pc-1]` (pc), Cloud; agents Irileth, Lydia, Hrongar, Farengar (iron), Claude Code on `[pc-1]`, Nightly backup (netting-job), Frag session; schedules recurring (cron and RRULE, America/Chicago), once, manual; 24 runs: 20 in the week of Mon 2026-12-14 covering all 9 statuses and all 4 triggers, 4 Lydia runs across the DST change 2027-03-14 (10:44Z before, 09:44Z after); run events with log lines; 3 personal events; 5 conflicts, one per SPEC rule (warning, warning, error, info, error); a plain different-device overlap (Lydia on Cloud and Claude Code on `[pc-1]`, Mon 10:50-11:02Z) not in conflicts. For B07: failed iron run `r-1214-lydia` with schedule, log lines, 2 outputs, sessionRef, github.com/grantblock/project_iron links and summary; every past run has a summary.
- `app/fake/server.ts`: `startFake(opts?) -> { url, close }` on `node:http`, `127.0.0.1`, port `BURST_FAKE_PORT` or 0. All CONTRACT-B02 endpoints; bearer `test-token`; idempotent `POST /api/run-events` on (runId, seq), status events only move forward in seq; `/api/occurrences` and `/api/conflicts` are `[]` stubs (B03, B09). Extras: CORS for the dev page; `POST /api/integrations/{jolt/open,shatter/open,distill/append}` recorded and served at `GET /__test/calls` as `[{ path, body }]`, cleared by reset (ISSUES row 4, B07).
- `app/fake/cli.ts` and `pnpm fake`: runs with `node --experimental-strip-types` (Node 22, no tsx or build step). That is why model and fake imports carry `.ts` extensions (`allowImportingTsExtensions` in tsconfig).
- Config: `zod` ^3.25 (approved, PLAN); Vitest includes `fake/**/*.test.ts`; tsconfig includes `fake`; ESLint allows `any` in test files, because Lydia's B02 tests use it and the Coder does not edit them.
- Coder unit tests `app/fake/fake-extras.test.ts` (4): call recording and reset, CORS preflight, B07 fixture needs.

## Commands and results
| Command | Result |
| --- | --- |
| `pnpm install` | ok (zod added, lockfile updated) |
| `pnpm test` | 6 files, 57 tests passed (Lydia B02: 21 contract + 23 fake; Lydia B01: 6; Coder: 4 new + 3 from B01) |
| `pnpm lint` | 0 problems |
| `pnpm build` | ok |
| `pnpm e2e` | 8/8 passed |
| `pnpm fake` | starts; `GET /api/runs?status=running` with token is 200, without token 401 |

## Assumptions
ISSUES row 9 (A): conflict rule ids, 404 on events for unknown runs, default clock, link formats, free-text Agent source type, and Event has no busy field.

## Questions for Grant
1. Add `busy?: boolean` to the personal `Event` so the "busy event" conflict rule has data (ISSUES 9)?
2. Should `links.branch` be a branch name (as now) or a full URL?

## Round 2 (Hrongar, review r1 fixes)
- Must-fix 1 (repo URL in fixture): not changed, per Planner (Irileth): github.com/grantblock/project_iron is this public repository and SPEC/B07 require links to it; Irileth logs it in ISSUES.
- Must-fix 2: `POST /api/run-events` validates a `status` event's `payload.status` against `RunStatusSchema` → 400 (event not recorded as seen; `applyEvent` also ignores invalid values). Request bodies are capped at 1 MB (`MAX_BODY_BYTES`) → 413, connection closed.
- Should-fix: malformed `%` escape in an id → 400; log `tail` must be a positive integer → 400; invalid `status` filter on `/api/runs` → 400; `access-control-allow-origin` now only on non-`/__test` routes (kept for `/api/*`).
- Reverted the unrelated `win.target` reformat in `package.json`.
- Six new unit tests in `fake/fake-extras.test.ts`; Lydia's tests unchanged. `pnpm test` 63 passed (was 57), `pnpm lint` clean, `pnpm build` ok.
- Not done (noted for B03): `/api/schedules`, `/agents`, `/devices` query filters; `engines.node`.
