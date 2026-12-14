# NT05 review r2 (Farengar)

Branch `netting/NT05-events` @ a15e25d, diff `5c0cd7f..a15e25d`. `pnpm install && pnpm test && pnpm build`: 71/71 pass, build green.

**Verdict: PASS.**

## B1 fixed
- `Last-Event-ID` is checked against 2^63-1 and rejected with 400 before `hijack()`, so no headers, timer or stream exist for it.
- Listeners (`close`, `error`) are registered before `writeHead`. The heartbeat timer is created only after setup succeeds. Setup is wrapped in try/catch that calls `end(s)`, which clears the timer and removes the sub.
- `events-r2.test.ts` covers three oversize values (400 JSON, not event-stream), `openStreams()` staying 0 over several heartbeats, 2^63-1 accepted, and cleanup on disconnect.

## N1-N7
- N1: cursor above the newest id is clamped to "from now" (tested).
- N2: empty header ignored.
- N3: stream dropped when `writableLength` exceeds 1 MiB (A).
- N4: INSERT and DELETE in one `BEGIN IMMEDIATE` transaction with rollback.
- N5: `topic IN (...)` filter in SQL.
- N6: recorded in ISSUES.md row 9 as (A).
- N7: `res.on("error")` added.

## Non-blocking
- The N3 cap and `openStreams()` have no dedicated test. Acceptable.
- `publish` is not safe to call while another SQLite transaction is open on the same connection (BEGIN would throw). No such caller exists now. Keep in mind for producers in later tasks.
- No secrets or hosts in the diff.
