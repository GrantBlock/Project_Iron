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
