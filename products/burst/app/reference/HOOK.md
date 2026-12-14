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
| `thisDeviceId` | the device id that counts as "this device" for Local (B06) | `?thisDevice=`, else `BURST_THIS_DEVICE` (Electron dev) / `VITE_BURST_THIS_DEVICE` (browser), else the first device Netting lists (`""` before load) |
| `filters` | `{ hiddenAgents: string[], solo: string \| null, hiddenKinds: string[], hiddenDevices: string[], hiddenStatuses: string[] }` (B06) | all empty, `solo: null` |

Query params (B04): `week=YYYY-MM-DD` (any date; its Mon–Sun week is shown), `now=<ISO-8601>` (pins the app clock: now-line, planned vs missed). Both honoured in every build.

Blocks (B04): `data-testid="block"` with `data-run-id` (run id, or `occ:<scheduleId>@<plannedStart>` for an occurrence with no run), `data-status`, `data-agent` (agent id). Built from `/api/runs` and `/api/occurrences` of the week's Central window by `src/data/blocks.ts` (`mergeAll` = B03's `mergeRuns` plus the runs no occurrence predicts). The view and the hook read the same `weekBlocks(state)`.

Data source (B04): browser dev/e2e: `VITE_BURST_FAKE_URL` (set by `playwright.config.ts`), token `test-token` (dev builds only). Electron: `window.burst.config()` → `{ nettingUrl, token }` from the main process; dev (not packaged) `BURST_NETTING_URL` (loopback http only) or `http://127.0.0.1:4317`, token `test-token`; packaged: none yet. The page's CSP `connect-src` is `'self'` plus that one origin.

Env vars: `BURST_E2E=1` (test mode; no main-process hook in B01), `BURST_DEV_URL` (loopback http dev server only; ignored when packaged).

Sidebar (B06, `src/sidebar/`): `mini-month` with `mini-day[data-date]` (click → the week holding it); `filter-agent[data-agent-id]` checkboxes grouped by kind (Iron, Claude Code, Netting, Frag) with `filter-agent-solo[data-agent-id]`; `filter-kind[data-kind]`, `filter-device[data-device-id]`, `filter-status[data-status]`; `lanes-toggle` (Off ↔ Agent); `scope-local` / `scope-shared`; `filter-conflicts` / `conflicts-count` (placeholder for B09). Filters apply to the merged items before layout (`src/sidebar/filters.ts`, used by `weekBlocks`), so `blocks` counts only shown blocks. Local = runs whose `deviceId` is `thisDeviceId` (predicted occurrences hidden, ISSUES 16).

Settings (B06): `view`, `lanes`, `scope`, `filters` restored at start and saved on change (`src/shell/persist.ts`). Browser: `localStorage["burst.settings"]` (try/catch). Electron: `<userData>/settings.json` via `window.burst.settings()` / `saveSettings()`, validated with zod and written by the main process (`src/native/settings.ts`, IPC `burst:settings`, `burst:save-settings`, app page only). Query param `thisDevice=<device id>`.

Electron e2e (B06): `BURST_E2E=1` (not packaged, no `BURST_NETTING_URL`/`BURST_NETTING_TOKEN`) starts the fake Netting server as a child on a free loopback port and uses its URL and token.
