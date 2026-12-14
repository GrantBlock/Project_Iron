<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B08 review r2, part 1 fixes + part 2 (Farengar)

Branch `burst/B08-live`; r1 fixes `1e7e35a`, part 2 `git diff 9486070..c6be337 -- products/burst`. Checked against `tickets/B08.md` (A5), `app/e2e/CONTRACT-B08.md`, r1.

**Verdict: CHANGES REQUESTED** (one real ordering bug in part 2; part 1 fixes are good).

## Checks
- `pnpm test` 17 files / 160 tests pass; `pnpm lint` clean; `pnpm build` ok, `check-no-dev-token: ok`. `e2e/b08-live.spec.ts` not run (blocked by ISSUES 19 (was 15), being fixed by the Planner-approved `ts` change; ignored as asked).
- Lydia's tests: no diff to `e2e/`, `fake/live.test.ts` or `src/data/live.test.ts` in part 2. Existing assertions edited by the coder: `src/native/ipc.test.ts` (CSP string gains the `ws://` origin) and `src/shell/store.test.ts` (snapshot gains `live: null`); both are the specified consequence of the new feature, not weakened. `fake/fake-extras.test.ts` only gains a test. Flag for Grant: these are edits to existing test files.
- No new hosts or dependencies. Packaged CSP unchanged: `nettingOrigin` is null when packaged, so `connect-src 'self'`; `ws://` is derived only from the one dev loopback http origin (`src/native/ipc.ts:37`). `dist/` has no `test-token`, no `127.0.0.1`, no `ws://` (the dev fallback `127.0.0.1:4317` is only in `dist-electron/native.cjs`, unchanged from B04, gated on `!packaged`).
- A5: the live message path applies directly via `upsertRun` (no polling); well inside 5 s. Reconnect back-fill starts on open and retries.
- `x-netting-now` is set only on `/api` answers and CORS-exposed; `runsAt` ignores an unparsable header; without it the first back-fill is skipped and the socket still starts (tested).

## r1 fixes (1e7e35a): all resolved
1. Back-fill loss: fixed. `lastSeen` stays put while `pending`; hello/`at` are held in `sockNow`/`sockAt` and applied only after a successful fetch; failed back-fills retry with backoff; `gen` drops stale work; `pending` carries over across a second drop. New test covers fail, second drop, recovery.
2. Fake socket error: fixed (`socket.on("error")` first in `upgrade`).
- Nits also taken: 1009 cap, 1002 on unmasked/fragmented/reserved, version 13 check (426), close code echo, first-open back-fill via `since`.

## Must-fix
1. **A live or back-fill message can put a run back into an older state** (`src/data/sync.ts:96-101` `upsertRun`, called from `:38`; also `:65-67`). `upsertRun` replaces the run unconditionally, and `Run` carries no version. Two real interleavings: (a) the reconnect/first-open back-fill `GET` is answered from a server snapshot taken before an event that the socket delivers first (the socket is open and delivering while the fetch is in flight); the later `GET` response then overwrites `succeeded` with `running`/`planned`, and nothing corrects it until another event for that run. (b) A week `reload()` whose `GET /api/runs` was taken before an event applied by the live channel replaces `data.runs` wholesale (`patchData`) with the older list, dropping the event. Fix: in `upsertRun` never replace a run with an older state, e.g. rank `planned/queued < running < succeeded/failed/missed/...` (terminal never replaced by non-terminal; same rank: take the one with later `endedAt`/`startedAt`, else the incoming), and in `reload` merge the fetched list through the same rule against the current `data.runs` instead of overwriting. Add a unit test in `sync-live.test.ts` (e.g. `onRun(failed)` then `onRun(running)` keeps `failed`).

## Nits
- `src/data/sync.ts:63-71`: a failed first load (`status: "error"`) never starts live, and later reloads that succeed do start it (fine); a message in the UI for "live" is not specified, ok.
- `src/data/sync.ts:60`: live runs from other weeks are upserted into `data.runs`; harmless (`weekBlocks` is built from `occurrences` plus runs and a week reload discards them), but a run outside the shown week can create an extra block via `mergeAll` if its `plannedStart` falls in the window only by clock skew; unlikely.
- `src/native/ipc.ts:37`: ws form is built by string slicing; `new URL` would be more robust. `nettingOrigin` already restricts to loopback http, so no risk.
- `HOOK.md`: documents `live` correctly; mention in the e2e contract that `live` is `null` until first load.
- `ISSUES.md` row 18 (was 14) correctly marks the new `x-netting-now` header as an assumption needing the real core [burst-port].

Signed: Farengar (Reviewer)
