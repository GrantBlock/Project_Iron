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
| `thisDeviceId` | the device id that counts as "this device" for Local (B06) | `?thisDevice=`, else `BURST_THIS_DEVICE` (Electron dev) / `VITE_BURST_THIS_DEVICE` (browser), else the first device Netting lists (`""` before load) |
| `filters` | `{ hiddenAgents: string[], solo: string \| null, hiddenKinds: string[], hiddenDevices: string[], hiddenStatuses: string[] }` (B06) | all empty, `solo: null` |

Query params (B04): `week=YYYY-MM-DD` (any date; its Mon–Sun week is shown), `now=<ISO-8601>` (pins the app clock: now-line, planned vs missed). B05: `view=day|week|month`, `date=YYYY-MM-DD` (the Day shown, or the month holding it; wins over `week`), `lanes=off|agent|device`. All honoured in every build.

Views (B05): Day = one `day-col` (`data-date`), 24 `hour-row`s, `now-line` on the date of `now`. Month = `month-cell` (`data-date`) per date of a Mon-start grid of whole weeks; inside, `month-count` (`data-status`, text "✓ 3") per status present and at most 3 `block`s (the earliest by start); click or Enter → Day of that date. Lanes (Day and Week) = `lanes-off|lanes-agent|lanes-device` buttons; `lane` (`data-lane-id` = agent or device id) per id present in the view's window, nested in each day column in Week; blocks side by side within a lane. A block crossing Central midnight continues from 00:00 on the next shown day as `data-testid="block-continued"` (same `data-run-id`; not a `block`, not counted).

Blocks (B04): `data-testid="block"` with `data-run-id` (run id, or `occ:<scheduleId>@<plannedStart>` for an occurrence with no run), `data-status`, `data-agent` (agent id). Built from `/api/runs` and `/api/occurrences` of the week's Central window by `src/data/blocks.ts` (`mergeAll` = B03's `mergeRuns` plus the runs no occurrence predicts). The view and the hook read the same `weekBlocks(state)`.

Data source (B04): browser dev/e2e: `VITE_BURST_FAKE_URL` (set by `playwright.config.ts`), token `test-token` (dev builds only). Electron: `window.burst.config()` → `{ nettingUrl, token }` from the main process; dev (not packaged) `BURST_NETTING_URL` (loopback http only) or `http://127.0.0.1:4317`, token `test-token`; packaged: none yet. The page's CSP `connect-src` is `'self'` plus that one origin and its `ws://` form (B08, dev only: packaged has no origin).

Live (B08): after the first successful week load the app opens `WS /api/live?token=` (`src/data/live.ts`, started by `src/data/sync.ts`) with `since` = the server clock of that load (`x-netting-now` header on `/api` answers; the fake sends its clock). Each changed run (live message, or `GET /api/runs?since=` back-fill on every reconnect) replaces the run in the loaded data (`upsertRun`), so blocks change `data-status` with no reload; a `running` block without `endedAt` reaches at least the now-line and grows as the clock ticks (30 s, unless `?now=` pins it). Backoff 0.5 s doubling to 10 s.

Env vars: `BURST_E2E=1` (test mode; no main-process hook in B01), `BURST_DEV_URL` (loopback http dev server only; ignored when packaged).

Sidebar (B06, `src/sidebar/`): `mini-month` with `mini-day[data-date]` (click → the week holding it); `filter-agent[data-agent-id]` checkboxes grouped by kind (Iron, Claude Code, Netting, Frag) with `filter-agent-solo[data-agent-id]`; `filter-kind[data-kind]`, `filter-device[data-device-id]`, `filter-status[data-status]`; `lanes-toggle` (Off ↔ Agent); `scope-local` / `scope-shared`; `filter-conflicts` / `conflicts-count` (B09: the number of conflicts of the visible dates, "–" until loaded). Filters apply to the merged items before layout (`src/sidebar/filters.ts`, used by `weekBlocks`), so `blocks` counts only shown blocks. Local = runs whose `deviceId` is `thisDeviceId` (predicted occurrences hidden, ISSUES 17).

Settings (B06): `view`, `lanes`, `scope`, `filters` restored at start and saved on change (`src/shell/persist.ts`). Browser: `localStorage["burst.settings"]` (try/catch). Electron: `<userData>/settings.json` via `window.burst.settings()` / `saveSettings()`, validated with zod and written by the main process (`src/native/settings.ts`, IPC `burst:settings`, `burst:save-settings`, app page only). Query param `thisDevice=<device id>`.

Electron e2e (B06): `BURST_E2E=1` (not packaged, no `BURST_NETTING_URL`/`BURST_NETTING_TOKEN`) starts the fake Netting server as a child on a free loopback port and uses its URL and token.

Conflicts (B09): the app loads `GET /api/conflicts?from&to` for the visible dates (Week Mon–Sun, Day the date, Month the grid; Central window). A `block` (Week, Day, Month) whose `data-run-id` is in a conflict holds `conflict-badge` (`data-severity` = the worst); Week/Day blocks also hold one `conflict-edge` per warning/error conflict, over its overlap window. Sidebar: `conflicts-list` with `conflict-item` per conflict that has at least one run the filters and scope show (`conflicts-count` counts the same) (`data-rule`, `data-severity`, `data-conflict-id`); a click sets `selectedRunId` to the conflict's first run id. Run detail: `detail-conflicts` with `detail-conflict[data-rule]` for the conflicts the selected run is part of. The hook adds no field.
Personal events (B10, read only, not part of `state()`): `data-testid="event"` with `data-event-id` (the UID, or `UID@YYYY-MM-DD` Central date for a recurring instance), `data-date`, `data-all-day` (`"true"`/`"false"`) and `data-calendar-id`, inside the Week view's `day-col`; never a `block`, never counted in `blocks`. Sidebar "Calendars": `data-testid="calendar-toggle"` with `data-calendar-id` and `aria-pressed` (on = shown). Loaded by one CalDAV `REPORT` per calendar to `<Netting origin>/dav/...` with the same Bearer token (`src/data/caldav.ts`, `src/events/`); the fake serves the fixture (`fake/dav.ts`).
