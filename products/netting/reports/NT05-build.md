# NT05 build — Event feed (Hrongar)

**Result:** 17/17 NT05 tests pass (3 runs, no flakes); full suite 68/68; `pnpm build` green. No test files edited.

## What was built
- `core/src/events.ts`: `createEvents` with `publish`, SSE route `GET /api/v1/events`, `closeDevice`, `closeAll`.
- `core.events.publish(...)` on the `createCore` result: stores synchronously, returns `FeedEvent` (string decimal id, `at` from the clock).
- Backlog: SQLite table `events` (schema v3), `INTEGER PRIMARY KEY AUTOINCREMENT` so ids never repeat after deletes or restarts. Retention (A): newest `eventRetention.maxEvents` (default 1000) kept, pruned on publish.
- Stream: topics validated against the SPEC 3.2 list (400 on unknown/empty); per-user filter; `Last-Event-ID` (digits only, else 400) back-fill and subscribe happen in one synchronous step, plus a per-stream `lastSent` guard: no gap, no duplicate. No header = live from the newest id.
- Heartbeat `: ping` every `sseHeartbeatMs` (default 15000, capped 25000).
- Revoke: `identity` gained optional `onRevoke(deviceId)`; core uses it to close that device's streams. Streams also close on `core.close()` (preClose).

## Notes (A)
- `PublishInput.topic` is typed `string` (runtime-checked) because the test passes a plain string; unknown topic throws.
- Per-topic scope checks not done (contract: any `status` token may subscribe).

## r2 (review r1: B1 + nits)
**Result:** NT05 tests 20/20 (3 runs, no flakes); full suite 71/71; `pnpm build` green. Lydia's tests not edited.
- **B1:** `Last-Event-ID` above 2^63-1 is 400 before `hijack()`. After hijack, `close`/`error` listeners are registered first; header write, back-fill and subscribe run in try/catch that calls `end()`; the heartbeat timer is created last, only on success.
- **N1 (A):** a cursor above the newest id is clamped to "from now".
- **N2:** empty/whitespace `Last-Event-ID` is ignored. **N3 (A):** a stream with over 1 MiB unsent is dropped. **N4:** insert + prune in one transaction. **N5:** backlog filters `topic IN (...)` in SQL. **N6:** recorded in `ISSUES.md` (A). **N7:** `res.on("error")` ends the stream.
- New: `core.events.openStreams(): number`.
