<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B06 build report (Hrongar, Burst Run 1)

Branch `burst/B06-sidebar` (B01–B04 + B11; Lydia's `e2e/b06-sidebar.spec.ts`, `e2e-electron/b06-settings.spec.ts`, `e2e/CONTRACT-B06.md` unchanged).

## What was built
- **Sidebar `app/src/sidebar/`**: `Sidebar.tsx` (Local | Shared, `lanes-toggle`, "Show all", Agents grouped by kind with checkbox + Solo, Devices, Status, Conflicts with a "–" count for B09), `MiniMonth.tsx` (Mon-first whole-week grid, ‹ › month paging, click → that week), `filters.ts` (zod `FiltersSchema`, `applyFilters`, O9 Local = runs on this device), `thisDevice.ts` (`?thisDevice=` → shell `BURST_THIS_DEVICE` → `VITE_BURST_THIS_DEVICE` → first device), `sidebar.css` (tokens only).
- **Store** (`shell/store.ts`): `filters`, `thisDeviceId`; `weekBlocks` filters the merged items before layout (memo key includes the filters); hook adds `thisDeviceId`, `filters`.
- **Persistence** (`shell/persist.ts`): view, lanes, scope, filters; browser localStorage (`burst.settings`, try/catch); Electron bridge. Loaded before the store and hook exist (`main.tsx` boots async), saved on every change.
- **Electron**: `src/native/settings.ts` (zod-validated load/save of `<userData>/settings.json`, temp file + rename, fs/path passed in); `ipc.ts` channels `burst:settings`, `burst:save-settings` (sender check), `config()` adds `thisDeviceId`, `parseFakeBanner`; `preload.cjs` exposes `settings()` / `saveSettings()`; `main.cjs` passes userData + fs/path, and in e2e mode starts the fake as a child on a free port (ISSUES 16), stopped on quit.
- **App.tsx**: left column body is `<Sidebar>` (scope switch moved there, same test ids). The header Lanes switch (`lanes-off|agent|device`) is untouched for B05; `lanes-toggle` and the header switch both set `state().lanes`, and either is persisted.
- Docs: `app/reference/HOOK.md`, `app/CLAUDE.md`, ISSUES row 16.

## Commands and results
| Command | Result |
| --- | --- |
| `pnpm test` | 15 files, 152 passed (new: `src/native/settings.test.ts` 4, `src/sidebar/sidebar.test.ts` 7; B01/B04 unit tests updated for the new hook fields) |
| `pnpm lint` | 0 problems |
| `pnpm build` | ok, check-no-dev-token ok |
| `pnpm e2e` (BURST_FAKE_PORT=4336 BURST_APP_PORT=1436) | 26/26 passed (B06 7, B04 11, B01 8) |
| `xvfb-run -a pnpm e2e:electron` | 2/2 passed (B06 1, B01 1); the first run after a cold build timed out once in the B06 test (not reproduced in 5 later runs; likely the fake's first cold start under load from the parallel B05 run) |

## Merge note for B05
B05 adds Day/Month/Lanes in the same files (`store.ts`, `App.tsx`, `url.ts`). B06 only adds fields to `ShellState`/snapshot, a filter step in `weekBlocks`, and swaps the left column body. B05's day/month block builders should call `applyFilters(items, filterContext(s))` the same way.

## Questions for Grant
1. Local hides predicted (not yet run) occurrences on this device; should Local show this device's planned occurrences too? (Lydia's test would need the change.)
2. Until device pairing exists, is "first device Netting lists" an acceptable default for "this device"?
3. Save the shown week and column states too, or only view/lanes/scope/filters (as now)?
