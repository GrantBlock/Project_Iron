<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B08 build report, part 1 (Hrongar, Burst Run 1)

Branch `burst/B08-live`. Part 1 only: the fake's live channel and back-fill, and the app-side client module. UI wiring (grid `data-status`, `state().live`) is part 2, after the Week view (B04).

## What was built
- `fake/live.ts` (new): hand-written RFC 6455 upgrade (no `ws` dependency added), unmasked text frames out, client close/ping handled. `WS /api/live?token=test-token`; a wrong or missing token gets 401, a path other than `/api/live` 404, an upgrade during a drop 503. On open each client gets `{ topic: "hello", now }` (fake clock). `drop()` closes every client (1001) and refuses upgrades for 1 s; `reset()` ends the refusal.
- `fake/server.ts` (small hooks only, for merging with B09/B11): `State.updated` (run id → fake clock `now` when an event applies); after an applied event, publish `{ topic: "runs", run, at }` (only the changed run; repeats do not publish); `GET /api/runs?since=<iso>` (at or after, combines with the other filters, 400 on a bad date); `POST /__test/drop-live`; `/__test/reset` ends a drop refusal; the hub is passed to `handle` as a 4th argument and wired with `server.on("upgrade")`; close destroys live sockets.
- `src/data/live.ts` (new): `connectLive({ baseUrl, token, onRun, onStatus })` → `{ status, lastSeen, nextDelayMs, close }`. Status `"reconnecting"` until open, `"connected"` once open. Backoff `backoffMs(n) = min(10 s, 0.5 s × 2^n)`, reset on open. `lastSeen` is the latest `hello.now` or `runs.at`; on every reconnect (not the first open) it back-fills with `GET /api/runs?since=<lastSeen>` (whole list when nothing was seen) and passes each run to `onRun`. Runs are validated with `RunSchema`.
- `vitest.config.ts`: two projects, `app` (jsdom: `src/**`, `test/**`) and `fake` (node: `fake/**`). Reason: under jsdom, Node's WebSocket (undici) throws "event argument must be an instance of Event" on open, so Lydia's `fake/b08-live.test.ts` timed out. Same files are included as before.

## Commands and results
| Command | Result |
| --- | --- |
| `pnpm test` | 11 files, 124 tests passed (Lydia's `fake/b08-live.test.ts`: 3/3; Coder unit `src/data/live.test.ts`: 4) |
| `pnpm lint` | 0 problems |
| `pnpm build` | ok |
| `pnpm fake` | starts; a Node WebSocket client receives the `hello` message |
| `pnpm e2e` (`e2e/b08-live.spec.ts`) | not run: part 2 (needs the Week view) |

## Notes and assumptions
- (A) `hello` and `at` are additions to CONTRACT-B08 (extra message/field, not tested by Lydia). They give the client a server-clock `since`, because the fake clock is not wall time.
- (A) Node's WebSocket fires `error` without `close` on a refused handshake; the client treats either as the end of that socket.
- Topics `devices` and `conflicts` are not published yet (not tested in B08; `publish` takes any topic).

## Questions for Grant
- None for part 1.
