<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B08 test contract (Lydia)

Tests: `e2e/b08-live.spec.ts` (browser), `fake/b08-live.test.ts` (Vitest; app config must include `fake/**/*.test.ts`, as for B02). Builds on B02/B04 contracts.

## Fake server
- `WS /api/live?token=test-token` (token in the query; wrong/missing token is refused). Messages are JSON text. On an applied run event: `{ "topic": "runs", "run": <full Run after the event> }` to every client. Topics `devices` and `conflicts` use `{ topic, ... }` likewise (not tested in B08). A repeat (applied:false) need not publish. Only the changed run is sent.
- `GET /api/runs?since=<iso>`: runs whose last update is at or after `since`. A run's update time is the fake clock `now` at the moment an event is applied (tests set `/__test/clock` first). Combines with the other filters.
- `POST /__test/drop-live` (no token): closes every WS client and refuses new `/api/live` upgrades for 1 s. Returns 2xx. `/__test/reset` ends the refusal.
- Status events: `{ type: "status", payload: { status } }` sets the run status (B02). The e2e posts that type.

## App
- Subscribes on load; `window.__burst.state().live` is `"connected"` once the socket is open, `"reconnecting"` while it is down or retrying. It flips to `"reconnecting"` within 5 s of a drop, back to `"connected"` within 10 s (backoff must reach a retry before then).
- Run changes update the matching `block`'s `data-status` and `state().blocks` counts with no reload (a `window.__marker` set by the test survives). After reconnect the app back-fills with `GET /api/runs?since=<last seen>` (or equivalent) so events posted while down appear.
