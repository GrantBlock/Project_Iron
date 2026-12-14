# NT05 review r1 (Farengar)

Branch `netting/NT05-events` @ 8e3539b, diff against its merge base with `netting/run`. `pnpm install && pnpm test && pnpm build`: 68/68 pass, build green.

**Verdict: CHANGES (1 blocking).**

## Blocking
**B1. A huge `Last-Event-ID` returns 200, then a dead stream and a leaked timer.**
`/^\d{1,19}$/` admits values above SQLite's int64 (e.g. `9999999999999999999`). The bigint bind in `backlog()` then throws. This happens after `reply.hijack()`, `writeHead(200)` and `setInterval`, and before `res.on("close")` is registered. I probed it with a real stream:
- the client gets status 200, never receives a later published event, and the stream never closes;
- the heartbeat interval is never cleared, because the Sub is not in `subs` and has no close listener, so it keeps writing to the socket after the client disconnects. That is a per-request timer and socket leak that any authenticated user can trigger.

Fix:
- Reject any value above 2^63-1 with 400 before hijacking.
- Register `res.on("close", ...)` and create the timer only after setup succeeds, or wrap the post-hijack setup in try/catch that calls `end(s)`.
- Add a test for an oversize id (Lydia owns tests; this needs a contract line, since the contract only says non-numeric is 400).

## Checked and OK
- **Auth:** `/api/v1/events` is not in the public paths. The handler also checks `req.auth`, so no token, an unknown token and a revoked token all give 401 (covered by tests).
- **Isolation:** `publish` fans out only to subs with the same `userId` and topic. `backlog` filters on `user_id` in SQL and then on topic. No cross-user leak live or on backfill.
- **Gap/duplicate on resume:** synchronous `node:sqlite` plus back-fill and `subs.add` in one synchronous block. `publish` cannot interleave. The per-stream `lastSent` guard makes duplicates impossible.
- **Retention:** AUTOINCREMENT ids never repeat; prune keeps the newest `maxEvents`. Persisted, so ids stay monotonic across a restart.
- **Disconnect cleanup:** on the normal path, `close` calls `end`, which clears the timer and removes the sub. `closeAll` runs on `preClose`.
- **Heartbeat:** `: ping` with no id, clamped to 10..25000 ms.
- **Revoke:** `onRevoke` is called after the DB update and closes only that device's streams.
- **Topic validation:** unknown, empty, trailing-comma and uppercase topics give 400; a repeated topic is accepted; an array-valued query gives 400.
- **Schema v3:** `CREATE ... IF NOT EXISTS`, index on `(user_id, id)`, and the meta bump is guarded. Migrating v2 to v3 is safe and repeatable.
- **Secrets / hosts:** none in the diff. Fixtures are synthetic.

## Non-blocking (nits)
- **N1.** `Last-Event-ID` greater than the newest id (store reset or a client bug) sets `lastSent = after`, so new events are silently dropped until ids pass it. I confirmed this. Consider clamping to the current max id.
- **N2.** Empty or whitespace `Last-Event-ID` returns 400. EventSource never sends it; ignoring an empty header would be more lenient.
- **N3.** No backpressure handling: `res.write` on a slow client buffers without limit. Consider dropping the stream when `res.writableLength` exceeds a cap.
- **N4.** `publish` does the INSERT and DELETE as two statements outside a transaction. A crash between them is harmless (the next publish prunes), but a transaction would be tidier.
- **N5.** `backlog` parses up to 1000 rows per reconnect and filters topics in JS. Fine at this scale. A `topic IN (...)` filter would be cleaner.
- **N6.** Retention is per core (as the contract says), so ids and pruning are global across all users. A busy user can evict a quiet user's backlog. State it in `ISSUES.md` as (A).
- **N7.** `res` has no `'error'` listener; add `res.on("error", () => end(s))`.
