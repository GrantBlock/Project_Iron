<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B06 review r1 (Farengar)

Branch `burst/B06-sidebar`, diff `origin/burst/run...HEAD -- products/burst`.

## Verdict: PASS (no must-fix). Two recommended changes and nits below.

Run results (products/burst/app): `pnpm test` 152/152; `pnpm lint` clean; `pnpm build` ok (incl. check-no-dev-token); `BURST_FAKE_PORT=4346 BURST_APP_PORT=1446 pnpm e2e` 26/26 (B01, B04, B06); `xvfb-run -a pnpm e2e:electron` 2/2 (restart restores view and an unchecked agent; settings.json exists).

## Checks
- Ticket and SPEC: mini month (click moves week), Local | Shared, agents grouped Iron / Claude Code / Netting / Frag with checkbox and solo, devices, status, Conflicts entry ("-" until B09), `state().filters` hook, no-reload filtering (store-driven), restore on start. Met.
- O9: Local = runs on this device only; Shared = all. Unplanned occurrences hidden in Local, recorded as A in ISSUES row 16. Met.
- settings.json (`src/native/settings.ts`): zod-validated on read and write, arrays capped, unknown keys dropped; bad or missing file returns defaults, never throws; write goes to `settings.json.tmp` then `renameSync` (atomic replace). Unit tests cover these. Met.
- IPC (`src/native/ipc.ts:70-85`): every handler, including both new settings channels, checks `senderFrame.url` via `isAppUrl`; save rejects invalid input. Met.
- Preload (`electron/preload.cjs`): B06 adds only `settings` and `saveSettings`. Met.
- localStorage (`src/shell/persist.ts:21-37`): every read and write in try/catch; the only use in src. Met.
- Tokens only: no hex, rgb or font literals in `sidebar.css` or the TSX; sizes are layout px. Met.
- Lydia's tests: `b06-sidebar.spec.ts` and `b06-settings.spec.ts` have no change since 326482f. Met.
- SPDX headers on all changed source files. Met (the `.md` contracts and reports follow the repo's existing convention).
- Lane: all changes in `products/burst`. Met.

## Must-fix
None.

## Should-fix (not blocking)
1. The e2e fake-spawn path sits in production code: `electron/main.cjs:50-87` (`startE2eFake`, `wantsE2eFake`, the `whenReady` branch, child kill hooks) and `parseFakeBanner` in `src/native/ipc.ts`. It cannot run in a packaged app: `wantsE2eFake` requires `!app.isPackaged`, and `electron/` is not where a packaged build reads `fake/cli.ts` from. A user's environment cannot trigger it in production, so I did not rate it must-fix. It does ship `child_process.spawn` and a PATH-resolved `node` in the release main process, and the guard is one boolean. It belongs in the test setup: have `playwright.config.ts` or the e2e-electron fixture start the fake on port 0 and pass `BURST_NETTING_URL` and `BURST_NETTING_TOKEN` to the launched app, which `main.cjs` already honours (dev only). That removes about 45 lines from main.cjs and the banner parser from the shipped bundle. Lydia's Electron test would need that fixture, so it is Grant's or Irileth's call because the tests are Lydia's.
2. `src/sidebar/Sidebar.tsx` and saved settings: a saved `solo` or hidden id for an agent or device that no longer exists is kept and silently hides everything, with "Show all" the only way out. Prune ids not in `s.data` on load, or at least show the "Show all" button when `solo` is set. (The button already shows when `solo` is set, so this is minor.)

## Nits
- `settings.ts:46-52`: no `fsync` before rename, so a power loss can leave a zero-length file; it is read as invalid and defaults apply, so the rule holds. A stale `.tmp` is overwritten next save.
- `main.cjs`: `isAppPage` uses `startsWith(startUrl)`; fine because both URLs end in `/`. Keep it that way.
- ISSUES row 16 is out of order (after 13); rows are never deleted so leave it, but number order would read better.
- The `config` channel returns the Netting token to the page (B04 design, reviewed there); it is not new in B06.
