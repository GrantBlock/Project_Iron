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

## Round 2 (Hrongar, review r1 fixes)
Fixes for `reviews/B08-review-r1.md`.
- Must-fix 1 (`src/data/live.ts`): a back-fill now reports success. While one is pending, `hello.now` and `runs.at` do not advance `lastSeen` (held per socket); on success `lastSeen` moves to that socket's latest hello/`at`. A failed back-fill (non-ok, throw, bad body) is retried with the same backoff (`minDelayMs` → `maxDelayMs`) while the socket is open; if the socket drops, the pending back-fill carries over and the next socket retries from the unchanged `since`. Comment added on why `since` is read when the fetch starts (superset, duplicates harmless).
- Must-fix 2 (`fake/live.ts`): `socket.on("error", () => {})` at the start of `upgrade()`, before any refusal.
- Nits: client frames over 1 MiB (`MAX_FRAME`) close with 1009; unmasked, fragmented/continuation and reserved-bit frames close with 1002; missing or non-13 `Sec-WebSocket-Version` gets 426 with `sec-websocket-version: 13`; a client close code is echoed; the header comment says what is checked. New option `since` (time of the caller's initial `GET /api/runs`): when given, the first open back-fills from it too. `connection: upgrade` is still not checked.
- Tests: `src/data/live.test.ts` +2 (failed back-fill kept at T1 and retried, second drop, then recovery delivers the missed event and `since` moves to the latest hello; first-open back-fill with `since`). New `fake/live.test.ts` +7 (30 clients hang up with RST mid-refusal and the fake stays up; 426 for missing/unsupported version; 1002 unmasked, 1002 reserved bits, 1002 fragmented, 1009 oversize; close code echoed). Lydia's `fake/b08-live.test.ts` untouched.

| Command | Result |
| --- | --- |
| `pnpm test` | 12 files, 133 tests passed |
| `pnpm lint` | 0 problems |
| `pnpm build` | ok |
| `pnpm fake` | starts; a Node WebSocket client receives `hello` |
| `pnpm e2e` (`e2e/b08-live.spec.ts`) | not run: part 2 |

- (A) Part 2 passes `since` = the server time of the initial load (e.g. the fake clock via `hello`, or a response header) when wiring the grid. Question for Grant: none.

## Part 2 (Hrongar, live status in the grid)
Merged `origin/burst/run` (B01–B04, B11); one conflict, `app/vitest.config.ts`: kept the B08 projects split (app jsdom, fake node) and added `../hooks/**/*.test.ts` (B11) to the app project. ISSUES: no B08 rows before; new rows 14 and 15.

- `src/data/sync.ts`: after the first successful week load, `connectLive` starts with `since` = the server clock of that load; each run goes through `upsertRun`; status into `store.live`. `stop()` closes it. Options `live`, `connect` (tests).
- `src/data/client.ts`: `runsAt(q)` = runs plus `x-netting-now`. `fake/server.ts`: `/api` answers carry `x-netting-now` (the fake clock), exposed to CORS.
- `src/shell/store.ts`: `live` in the state and in `window.__burst.state()` (`null` until started).
- Running blocks: B04's `buildBlocks` already draws a `running` run without `endedAt` to at least now, and the clock ticks every 30 s, so they grow with the now-line.
- `src/native/ipc.ts`: CSP `connect-src` adds `ws://<host:port>` of the dev loopback Netting origin (packaged: no origin, so none).
- Tests: `src/data/sync-live.test.ts` +2, `fake/fake-extras.test.ts` +1, `ipc.test.ts` and `store.test.ts` updated.

| Command | Result |
| --- | --- |
| `pnpm test` | 17 files, 160 tests passed |
| `pnpm lint` | 0 problems |
| `pnpm build` | ok (check-no-dev-token ok) |
| `pnpm e2e` (4338/1438) | 19 passed, 2 failed: both `b08-live.spec.ts` tests, at "post running" (ISSUES 15: spec's `ts` is not a date) |
| same 2 tests, `ts` fixed in a throwaway copy | 2 passed |
| `xvfb-run -a pnpm e2e:electron` | 1 passed |

## Questions for Grant
- ISSUES 15: Lydia to fix the `ts` in `e2e/b08-live.spec.ts`.
- ISSUES 14: is the `x-netting-now` header the right way for the real core to give its clock?
