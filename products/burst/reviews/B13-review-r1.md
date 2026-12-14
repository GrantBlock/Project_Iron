<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B13 review r1 (Farengar)

Branch `burst/B13-polish` at dfc006a. Ticket B13 is `Draft (not yet approved by Grant)`. `pnpm test` 30 files / 297 passed; `pnpm lint` clean (build and e2e left to Lydia).

## Verdict: PASS (with should-fix items for Hrongar or the Planner)

No must-fix bugs.

## Must-fix
None.

## Checks
- **Electron security.** `main.cjs` no longer has `child_process` or `BURST_E2E`. The Netting URL and token come only from env, and `nettingOrigin(..., app.isPackaged)` returns none when packaged. `DEV_TOKEN` and `THIS_DEVICE` are null when packaged. The `BURST_NET_LOG` request log is `!app.isPackaged` only. Nothing test-only is reachable in a packaged app.
- **Navigation.** `will-navigate` and `will-redirect` both go through `navigationGuards` (links.ts:73-103). Off-app and malformed/empty URLs are prevented. Redirects never open externally. Only `will-navigate` reaches `externalLinks.open`, which keeps the repo-URL validation. `isAppUrl` is origin-equal to `startUrl`, unchanged. `window.open` is still denied.
- **Debounce (sync.ts conflictsSoon / refreshConflicts).** One timer, cleared and re-armed on each event. `stop()` clears it, and `refreshConflicts` re-checks `stopped`, `seq` and `keyOf()` after the await. `patchData({conflicts})` does not change range or visible dates, so the store subscription cannot re-trigger it. No loop. Errors keep the last list.
- **Tests.** Lydia's B13 tests have one change since 0e9cebc: c6ceb79, by Lydia herself ("fix DST hour-row lookup", `e2e/b13-polish.spec.ts`, 2 hour-row lookups). The Coder did not touch them. The build report says "unchanged", which is true only for the Coder's commits. The b01/b06/b07 specs are on `helpers/fake.ts` as approved. b12-network.spec.ts was changed by the Coder, and the change is mechanical: `startFake`, `appEnv`, `BURST_NET_LOG`, `fake.stop()`. Assertions are unchanged.
- **SPDX.** Present in every new file (fake.ts, b13 specs, CONTRACT-B13.md, B13-build.md).
- **Lane.** Only `products/burst/**` changed.
- **fake.ts.** `startFake` rejects on early exit or a 15 s timeout, but `child.on("exit")` can reject after resolve (harmless). If it rejects on timeout, the child is not killed (see nit 3).

## Should-fix (ticket gaps, not bugs)
1. **Ticket build item 2 is only partly done.** "Block labels keep the agent's initials when narrow" is not implemented. The build report admits it, and it is not in the acceptance tests. Needs Grant or the Planner to accept the deferral or order it.
2. **Lane headers sit at 00:00.** `columns.tsx:145-148`, `shell.css:120-126` (`.lane-header` at `top: 0`, absolute). After the view scrolls to the first block, the header is out of sight, so "readable lanes" (B05 retest) is only met at the top of the day. Day's sticky header row covers it. Week does not. A sticky `top: 0` inside the scrolling container would fix it. A header at 00:00 also overlays blocks that start at midnight (14 px, pointer-events none).
3. **ISSUES 12 (DST heights).** No product change. The fix was Lydia's test lookup. Fine if ISSUES 12 was a test artefact. Record that in ISSUES so the Planner does not read it as a code fix.

## Nits
1. `shell.css:123` has literal `font-size: 10px; line-height: 14px; padding: 0 2px`. "Tokens only" suggests `--label-size` (10.5px exists) or a spacing token. `var(--bg, transparent)` fallback is unneeded.
2. `Sidebar.tsx` `Check`: the `ref` callback is a new function every render, so React re-runs it each render. That is intended here (indeterminate has no attribute), but `aria-checked="mixed"` on a native checkbox is redundant, and some ARIA linters flag it.
3. `fake.ts` `startFake`: on the 15 s timeout or error, the spawned child is not killed (leaks a node process in a failing run).
4. `reload()` in flight when a live update arrives: the debounced refresh writes conflicts, then the older `reload` overwrites them with its own (possibly pre-event) list. It is bounded by the next live event, and the window is small.
5. `parseFakeBanner` is exported from `ipc.ts` but unused by main now. Fine to keep for its unit test, but dead in the release bundle.

Farengar (Reviewer)
