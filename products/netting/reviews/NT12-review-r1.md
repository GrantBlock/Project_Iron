# NT12 review r1 (Farengar, Reviewer Team A)

Branch `netting/NT12-schedules`, head 9d0bf381. Verdict: **CHANGES** (1 blocking item).

## Run
- `pnpm install && pnpm test && pnpm build` in `products/netting`: 68 files passed, 1 skipped; 1095 tests passed, 16 todo; app build OK.
- `git diff origin/netting/run -- products/burst` is empty: Burst is imported read-only (B03 `expandOccurrences`, B09 `detectConflicts`).

## Blocking
**B1. `GET /api/v1/occurrences` has no range cap (DoS).** Only Burst's per-schedule output cap (10,000) applies; the day walk and sort are synchronous and unbounded in the window length, and the output is 10,000 per schedule.
Measured with 20 schedules (cron, America/Chicago):
- `0 4 * * *`, 1970 to 9999: 200,000 items in 2.3 s.
- `0 0 31 2 *` (never matches), same range: 0 items in 5.8 s.
Both block the event loop for every client. Fix: cap `to - from` (for example 366 days (A), 400 `bad_request` over it) and cap total items. Add a test for the 400.

## Checks that pass
- **RRULE/cron errors:** Burst throws on malformed rules or unsupported parts. Schedules are seed-only in Run 1 (no write API), so no user input reaches a rule. Bad `from`/`to` give 400 (`parseDate`). See N1.
- **Idempotency:** the `(run_id, seq)` PK plus a pre-check and `BEGIN IMMEDIATE`. `node:sqlite` is synchronous, with no `await` between check and insert, so concurrent posts are safe. The run is a fold of the ledger in seq order, so arrival order does not matter. A replay returns 200 `{applied:false}`.
- **Scope:** every route calls `need()` (401 without auth, 403 without `schedules`).
- **Logs:** `tail` is limited to 1-7 digits. The log query still reads every line (N3).
- **Retention:** 90 days of runs and 30 days of logs, by the injected clock. Running, queued and planned runs are kept. Pruned log rows keep their ledger entry, so replays are still not applied.
- **`/dav/`:** auth first (401), 501 without `radicaleUrl`. Only an allowlist of request headers is forwarded, so `Authorization` and cookies are not. The target host is always `radicaleUrl`; redirects are `manual`; `set-cookie` is dropped from the response; 10 s timeout; 502 when unreachable. The 1 MB body limit holds. See N2.
- **Hook:** sends only status, hook name, session id and (on Stop) the summary, to `NETTING_AGENT_URL` with `NETTING_APP_TOKEN`. Both come from the environment, with no defaults. It exits 0 on every error with a 2 s timeout. The opt-in file is searched only up to the git root. See N5.
- **Lydia's DST fix is correct.** On 2027-03-14 (spring forward at 02:00 CST) 00:30 local is still CST (UTC-6), so 06:30Z. From 03-15 it is CDT (UTC-5), so 05:30Z. The new 03:30 test (09:30Z on 03-13, 08:30Z on 03-14) is also right. Burst's `zonedToUtc` handles each time when DST is near.
- **`tsconfig.base.json` `zod` path:** acceptable for Run 1. `paths` resolve relative to the base file, and it is `tsc`-only (`noEmit`), so there is no runtime effect. It does force every package to resolve `zod` from core, which is unneeded for app and agent. Prefer moving it to `core/tsconfig.json` (N4).
- **`identity.ts`/`server.ts`:** the changes are minimal (export `authenticate`; register, migrate, start and stop schedules; `maintenance.run` now also runs schedule retention).

## Nits (non-blocking)
- **N1.** One malformed seeded schedule makes the whole `/occurrences` call a 500. Validate in `seed()`, or catch per schedule. Note the 400-not-500 requirement is met only because there is no write API yet.
- **N2.** `/dav/` builds the target from the raw URL, so `/dav/../admin/x` resolves to `http://radicale/admin/x` and escapes a path prefix in `radicaleUrl` (checked with `new URL`). It stays on the same host. Reject `..` and encoded dot segments. `/dav/` also needs only a valid token, not the `schedules` scope; document this or require it. The upstream response body is buffered without a cap.
- **N3.** The log endpoint loads all log rows before slicing; use `ORDER BY seq DESC LIMIT`. The per-run event count is unbounded and `build()` refolds the whole ledger on every post (O(n^2)). Cap events per run, and cap `payload` keys or size below the 1 MB body limit (for example 16 KB (A)).
- **N4.** Scope the `zod` path to core (see above).
- **N5.** Any device with the `schedules` scope can post events to any existing `runId`, and `deviceId` and `agentId` come from the payload. Schedules and runs are shared by design (A), so per-user isolation is not enforced. Confirm that this is intended. The Stop summary (up to 2,000 chars of the last assistant message) goes to a shared, public-feed-visible run record; confirm that is acceptable.
- **N6.** The hook's fixed `seq` (1 and 2) means a resumed session's second Start is dropped as a replay. This is acceptable and in line with the contract (A).
