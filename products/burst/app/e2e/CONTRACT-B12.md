<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B12 test contract (Lydia)

Tests: `e2e/b12-perf.spec.ts` (A11), `e2e/b12-network.spec.ts` (A12). Env `BURST_FAKE_URL`, token `test-token`. Viewport 1440x1000.

## Fake test control (new)
`POST /__test/seed-runs` body `{ "count": 500, "week": "2026-12-14" }` (no token, like the other `/__test/*`). `week` is a Monday (Central). Adds `count` runs, ids unique (e.g. `seed-0001`), spread over the Mon-Sun Central days of that week, starts inside the week, mixed statuses (at least planned/succeeded/failed/running), valid agent/device ids, `startedAt ?? plannedStart` set, 5-30 min long, overlaps allowed. Answers `200 { seeded: <count> }`. They show in `GET /api/runs` (and `?from&to`). `POST /__test/reset` removes them. Calling it twice adds again. 400 for a bad `count` or `week`.

## Perf (A11)
- After reset + seed, `/?week=2026-12-14&now=2026-12-16T15:00:00Z` is opened twice (first load warms the dev server); the second is measured.
- Time = `performance.now()` in the page (ms since navigation start) at the first moment `window.__burst.state().blocks` sums to at least 500 (fixture runs of the week add to the total). Must be < 1000 ms. The DOM `block` count equals that sum.
- Optional hook field: `state().renderedAt` is not required.
- Month scroll over 12 months (where B05 is done) is not tested here.

## Network (A12)
- Records every `request` (page.on) and every WebSocket across: Week (open), a block click, Day (`view-day` control) and Month (`view-month` control) when those controls exist (steps skipped otherwise).
- Every http/https/ws/wss URL has origin equal to the app's own origin (`http://localhost:<BURST_APP_PORT|1420>`, ws same host) or the fake's origin (`BURST_FAKE_URL`, ws same host). `data:`, `blob:` and `about:` are not network and pass. No fonts.googleapis.com, fonts.gstatic.com or any other host: fonts are local.
- At least one request reaches the fake (the app really loaded data) and at least one block exists.
