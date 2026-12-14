<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B13 build report (Hrongar, Burst Run 1): polish from reviews and retests

Branch `burst/B13-polish`, `origin/burst/run` (B01–B12) merged with no conflicts. Lydia's B13 tests (`e2e/b13-polish.spec.ts`, `e2e-electron/b13-main.spec.ts`, `e2e-electron/helpers/fake.ts`, the b01/b06/b07 Electron specs on the helper, `src/native/b13-redirect.test.ts`) are unchanged. Ticket B13 is `Draft (not yet approved by Grant)`.

## What was built
1. **No fake in the release main process** (ISSUES 17): `electron/main.cjs` has no `child_process`, `spawn` or `BURST_E2E`; Netting URL and token come only from `BURST_NETTING_URL` / `BURST_NETTING_TOKEN` (unpackaged), set by the test fixture's fake. B12's request log is now gated on `BURST_NET_LOG=1` (unpackaged only). The Coder's own `e2e-electron/b12-network.spec.ts` uses `startFake()` / `appEnv(fake, { BURST_NET_LOG: "1" })`. `parseFakeBanner` stays exported in `src/native/ipc.ts` (unit-tested; no longer used by main).
2. **Lane headers**: every `lane` (Day, and each day column of Week) holds a `lane-header` with `data-lane-id` and the full agent or device name, absolute at the lane's top (00:00), 10 px text, ellipsis, no pointer events. (A) It sits at 00:00, so after the view scrolls to the first block it is out of sight; Day keeps its sticky lane names in the header row. Not done: block labels keeping the agent's initials when narrow (not in the acceptance tests).
3. **DST-day heights** (ISSUES 12): Lydia's tests pass with no change; blocks use wall-clock minute for top and real duration for height.
4. **Sidebar**: the kind checkbox sets the DOM `indeterminate` (and `aria-checked="mixed"`) when the kind is shown and some but not all of its agents are hidden. The sidebar-scroll test passed with no change.
5. **`will-redirect`**: `navigationGuards(shell, isAppUrl)` in `src/native/links.ts` returns `{ openWindow, willNavigate, willRedirect }`; both prevent anything `isAppUrl` rejects (empty, malformed included); only `willNavigate` opens a repository link externally. Exported through `dist-electron/native.cjs`; `main.cjs` wires `will-navigate` and `will-redirect`.
6. **Live conflicts** (ISSUES 22): after a live run update, `src/data/sync.ts` reloads `GET /api/conflicts` for the visible dates, debounced 500 ms (`CONFLICTS_DEBOUNCE_MS`); dropped if a full reload or a range change happened meanwhile; on error the last list is kept.

## Commands and results
| Command | Result |
| --- | --- |
| `pnpm install` | ok (lockfile unchanged) |
| `pnpm test` | 30 files, 297 passed |
| `pnpm lint` | ok |
| `pnpm build` | ok, check-no-dev-token ok |
| `pnpm e2e` (BURST_FAKE_PORT=4343 BURST_APP_PORT=1443) run 1 / run 2 | 76 passed / 76 passed (incl. 10 of b13-polish) |
| `xvfb-run -a pnpm e2e:electron` | 6 passed; no `[agent-proxy]` lines |

## ISSUES
No new rows: every B13 test passes as written.
