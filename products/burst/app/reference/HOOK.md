<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# `window.__burst` (test hook, version 1)

Installed by `src/main.tsx` (`src/shell/store.ts`) in every build, browser and Electron. Read only: `window.__burst` is a frozen object with one member.

`state()` returns a fresh plain object on every call (including `columns`); changing it changes nothing in the app.

| Field | Values | Default |
| --- | --- | --- |
| `version` | `1` | `1` |
| `app` | `"Burst"` | `"Burst"` |
| `accent` | the accent colour | `"#8F8793"` |
| `theme` | `"light"` \| `"dark"` (the computer's setting) | from the system |
| `view` | `"day"` \| `"week"` \| `"month"` | `"week"` (O6, A) |
| `lanes` | `"off"` \| `"agent"` \| `"device"` | `"off"` (A) |
| `scope` | `"local"` \| `"shared"` | `"shared"` (O9) |
| `columns` | `{ left, right }`, each `"expanded"` \| `"collapsed"` | both `"expanded"` |
| `week` | `{ start: "YYYY-MM-DD" }`, the Monday (Central) of the shown week (B04) | the week of `now` |
| `blocks` | `{ [status]: count }` of the `block` elements of the shown week, by `data-status` (B04); `{}` until loaded | `{}` |
| `selectedRunId` | the clicked block's `data-run-id`, or `null` (B04) | `null` |
| `live` | `"connected"` \| `"reconnecting"`: the live channel `WS /api/live` (B08); `null` before it starts (no Netting, or before the first load) | `null` |

Query params (B04): `week=YYYY-MM-DD` (any date; its Mon–Sun week is shown), `now=<ISO-8601>` (pins the app clock: now-line, planned vs missed). Both honoured in every build.

Blocks (B04): `data-testid="block"` with `data-run-id` (run id, or `occ:<scheduleId>@<plannedStart>` for an occurrence with no run), `data-status`, `data-agent` (agent id). Built from `/api/runs` and `/api/occurrences` of the week's Central window by `src/data/blocks.ts` (`mergeAll` = B03's `mergeRuns` plus the runs no occurrence predicts). The view and the hook read the same `weekBlocks(state)`.

Data source (B04): browser dev/e2e: `VITE_BURST_FAKE_URL` (set by `playwright.config.ts`), token `test-token` (dev builds only). Electron: `window.burst.config()` → `{ nettingUrl, token }` from the main process; dev (not packaged) `BURST_NETTING_URL` (loopback http only) or `http://127.0.0.1:4317`, token `test-token`; packaged: none yet. The page's CSP `connect-src` is `'self'` plus that one origin and its `ws://` form (B08, dev only: packaged has no origin).

Live (B08): after the first successful week load the app opens `WS /api/live?token=` (`src/data/live.ts`, started by `src/data/sync.ts`) with `since` = the server clock of that load (`x-netting-now` header on `/api` answers; the fake sends its clock). Each changed run (live message, or `GET /api/runs?since=` back-fill on every reconnect) replaces the run in the loaded data (`upsertRun`), so blocks change `data-status` with no reload; a `running` block without `endedAt` reaches at least the now-line and grows as the clock ticks (30 s, unless `?now=` pins it). Backoff 0.5 s doubling to 10 s.

Env vars: `BURST_E2E=1` (test mode; no main-process hook in B01), `BURST_DEV_URL` (loopback http dev server only; ignored when packaged).
