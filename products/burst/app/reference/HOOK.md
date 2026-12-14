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
| `date` | `"YYYY-MM-DD"` (Central): the Day shown, or the Month's anchor date (B05); in Week, the date Day would open is computed on switching | the date of `now` |
| `blocks` | `{ [status]: count }` of the merged blocks of the shown view, by `data-status`: the week (Week, B04), the day (Day), the whole month grid (Month) (B05); continuations past midnight are not counted; `{}` until loaded | `{}` |
| `selectedRunId` | the clicked block's `data-run-id`, or `null` (B04) | `null` |
| `live` | `"connected"` \| `"reconnecting"`: the live channel `WS /api/live` (B08); `null` before it starts (no Netting, or before the first load) | `null` |

Query params (B04): `week=YYYY-MM-DD` (any date; its Mon–Sun week is shown), `now=<ISO-8601>` (pins the app clock: now-line, planned vs missed). B05: `view=day|week|month`, `date=YYYY-MM-DD` (the Day shown, or the month holding it; wins over `week`), `lanes=off|agent|device`. All honoured in every build.

Views (B05): Day = one `day-col` (`data-date`), 24 `hour-row`s, `now-line` on the date of `now`. Month = `month-cell` (`data-date`) per date of a Mon-start grid of whole weeks; inside, `month-count` (`data-status`, text "✓ 3") per status present and at most 3 `block`s (the earliest by start); click or Enter → Day of that date. Lanes (Day and Week) = `lanes-off|lanes-agent|lanes-device` buttons; `lane` (`data-lane-id` = agent or device id) per id present in the view's window, nested in each day column in Week; blocks side by side within a lane. A block crossing Central midnight continues from 00:00 on the next shown day as `data-testid="block-continued"` (same `data-run-id`; not a `block`, not counted).

Blocks (B04): `data-testid="block"` with `data-run-id` (run id, or `occ:<scheduleId>@<plannedStart>` for an occurrence with no run), `data-status`, `data-agent` (agent id). Built from `/api/runs` and `/api/occurrences` of the week's Central window by `src/data/blocks.ts` (`mergeAll` = B03's `mergeRuns` plus the runs no occurrence predicts). The view and the hook read the same `weekBlocks(state)`.

Data source (B04): browser dev/e2e: `VITE_BURST_FAKE_URL` (set by `playwright.config.ts`), token `test-token` (dev builds only). Electron: `window.burst.config()` → `{ nettingUrl, token }` from the main process; dev (not packaged) `BURST_NETTING_URL` (loopback http only) or `http://127.0.0.1:4317`, token `test-token`; packaged: none yet. The page's CSP `connect-src` is `'self'` plus that one origin and its `ws://` form (B08, dev only: packaged has no origin).

Live (B08): after the first successful week load the app opens `WS /api/live?token=` (`src/data/live.ts`, started by `src/data/sync.ts`) with `since` = the server clock of that load (`x-netting-now` header on `/api` answers; the fake sends its clock). Each changed run (live message, or `GET /api/runs?since=` back-fill on every reconnect) replaces the run in the loaded data (`upsertRun`), so blocks change `data-status` with no reload; a `running` block without `endedAt` reaches at least the now-line and grows as the clock ticks (30 s, unless `?now=` pins it). Backoff 0.5 s doubling to 10 s.

Env vars: `BURST_E2E=1` (test mode; no main-process hook in B01), `BURST_DEV_URL` (loopback http dev server only; ignored when packaged).
