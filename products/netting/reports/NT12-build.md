# NT12 build — Schedule store (Hrongar)

**Branch:** `netting/NT12-schedules` · **Tests:** Lydia's `core/test/schedules/*` (unedited).

## Built
- `core/src/schedules/store.ts`: run agents, schedules (read only; `core.schedules.seed`), `GET /occurrences` (Burst B03 `expandOccurrences`, relative read-only import), runs from an idempotent `(runId, seq)` ledger (`POST /run-events`, out-of-order safe, hook runs resolved from the posting PC), `GET /runs` filters + `since`, `GET /runs/{id}/log?tail=`, `GET /conflicts` (Burst B09 `detectConflicts`, 5 rules), feed events `run.updated` / `conflict.updated` on topic `runs`, retention (90 d runs, 30 d logs) via `core.maintenance.run()` and an hourly timer.
- `core/src/schedules/dav.ts`: `/dav/` auth first, 501 without `radicaleUrl`, else proxy (bearer token not forwarded; 502 when unreachable).
- `agent/hooks/netting-hook.mjs`: SessionStart/Stop to the Agent's `/api/v1/agent/run-events`, opt-in file, 2 s timeout, always exit 0.
- Registration only in `server.ts`, `identity.ts` (exports `authenticate`), `tsconfig.base.json` (zod path for Burst's types).

## Result
- 73 of 74 NT12 tests pass. One wrong test left as is: ISSUES 31 (DST expectation for 00:30 local on the change day).
- Assumptions: ISSUES 32.

## r2 (review r1 CHANGES: B1, N1-N5)
- B1: `/occurrences` returns 400 `range_too_large` when the range is over 62 days and 400 `too_many` above 5000 items. Missing `from`/`to` is 400. Schedules are filtered by agent/device before expansion and expanded one at a time, so the call stops as soon as the cap is passed. The never-matching cron test passes well under 500 ms.
- N1: a malformed rule is skipped. N2: raw or percent-encoded dot segments in `/dav/` are 400 before Radicale is contacted. N3: `tail` is capped at 2000 and read with `ORDER BY seq DESC LIMIT`. N5: runs have an owner user, and other users get 404. N4: the `zod` path moved to the core and install tsconfigs.
- Tests: 83 of 84 NT12 tests pass, 1103 overall. The N2 traversal test is wrong: `fetch` normalizes the paths before sending. See ISSUES 33; assumptions are in ISSUES 34.
