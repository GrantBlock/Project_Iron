<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B06 test contract (Lydia)

Tests: `e2e/b06-sidebar.spec.ts` (browser, fake via `BURST_FAKE_URL`, token `test-token`), `e2e-electron/b06-settings.spec.ts`. Builds on B01 and B04 contracts (same query params `week`, `now`; `block` ids with `data-run-id`, `data-status`, `data-agent`).

## New test ids
| id | element / attributes |
| --- | --- |
| `mini-month` | the mini month container |
| `mini-day` | one button per visible date; `data-date="YYYY-MM-DD"`. Click moves the week so it contains the date (`state().week.start` = that Monday) |
| `filter-agent` | the checkbox `<input>` per agent, `data-agent-id`; checked = shown. Agents grouped by kind in the DOM |
| `filter-agent-solo` | solo button per agent, `data-agent-id`; click = only that agent shown |
| `filter-kind` | checkbox per kind, `data-kind` = `iron` \| `claude-code` \| `netting-job` \| `frag` (the agent's `kind`) |
| `filter-device` | checkbox per device, `data-device-id` |
| `filter-status` | checkbox per run status, `data-status` |
| `lanes-toggle` | button that flips `state().lanes` |

All filters apply with no page reload. A block is shown if its agent, kind, device and status are all not hidden (and, with `solo`, its agent is the solo one).

## Hook additions to `state()`
- `thisDeviceId: string` — the device id that counts as "this device" (must be a fixture device id).
- `filters: { hiddenAgents: string[], solo: string | null, hiddenKinds: string[], hiddenDevices: string[], hiddenStatuses: string[] }` (agent/device ids, kind and status values).
- Local scope (`scope-local`) shows only blocks whose run's device is `thisDeviceId`; Shared shows all.

## Persistence
Browser: `localStorage`; reload restores `view`, `lanes`, `scope`, `filters`. Electron: `<userData>/settings.json` (valid JSON) written by the main process; relaunch with the same `XDG_CONFIG_HOME` restores them. In the Electron test the app must load the filter lists (agents) without extra env beyond B01's launch.
