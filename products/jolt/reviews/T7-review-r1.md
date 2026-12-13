<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T7 review, round 1 (Farengar, Reviewer, Team A)

Branch `jolt/T7-pins` at cac1960 (Lydia 1003ef8; Hrongar a10c82d, 5a89214, cac1960), diffed against `origin/jolt/run`.

## Verdict: PASS (no required changes). Two points for Grant (A) below.

## Runs (all in `products/jolt/app` unless noted)
| Check | Result |
| --- | --- |
| `pnpm test` | 39 files, 561 tests passed |
| `pnpm lint`, `pnpm build` | clean |
| `pnpm e2e --trace off` | 152 passed |
| `xvfb-run -a pnpm e2e:electron` x2 | 36 passed, 36 passed |
| `pnpm ref --trace off` | 98 passed, 2 failed: the two known prototype fails (t1-frame default theme Aura; t3-explorer pinned marker in History). No T7 ref spec failed |
| Race check: 4 parallel `t8-picker t6-clipboard` Electron runs, twice | 8 of 8 runs passed (15/15 each) |
| `products/jolt/client` `pnpm test` | 32 passed |

No servers left running.

## Ticket, contract, lane
- Ticket T7 build items 1 to 5 and the three acceptance lines are met: pin/unpin with label, Pinned first, A to B within 2 s (browser and two Electron instances), masked refused, peer clips listed metadata only, Pull, `pin.added`/`pin.removed`, offline grey (J2). Contract sections match the code.
- Lydia's test files (`e2e/t7-*`, `e2e-electron/t7-pins.spec.ts`, `reference/specs/t7-pins.spec.ts`, `src/clipboard/pins.test.ts`, `T7-CONTRACT.md`) are unchanged by the Coder (diff 1003ef8..HEAD is empty for them). Changed since 1003ef8 in test areas: `test/fakes/fakeAgent.ts`, `fakeCore.ts` and `src/native/pins.test.ts`; T7-CONTRACT section 4 names the fakes as the Coder's files, so this is in lane. The T6 spec removal and seed-pin deletion are Lydia's (Planner accepted).
- Lane: only `products/jolt/app/**` and `products/jolt/ISSUES.md` changed. No `client/` change. SPDX header present on every new source file. CSS uses tokens only (`--accent`, `--space-*`, `--fs-xs`, `--opacity-offline-row` etc.); no hex, rgb or hard-coded colours added. No dependency change (package.json and lockfile untouched). No secrets, real names, IPs or tailnet names; secret-like test markers are built from fragments.

## Security
- Masked/blocked never pinned: `canPin` refuses non-clean and content-less clips in the UI (button disabled, stub has no Pin), in `pinRequest` (throws before any request), in the main process (`pins.ts` pins its own copy by id, and refuses a stub or unknown id before any request), in the fake Agent and the fake core (Lydia's e2e cover each layer).
- Peer clips arrive stripped: `stripPeer` removes content, blobRef and preview and drops non-clean clips, applied in the main process and again on the page (`parsePeerList`); events are re-validated (`checkPinEvent`). Content reaches the page only from Pull, one clip, and only a clean text/markdown clip whose id (and device) matches the one clicked (`pulledClip`, checked in both builds). Pull in the main process is allowed only for ids that module itself listed for that device.
- Peer content is never logged: no logging in `pins.ts`, `pinSource.ts` or the hook; the IPC log records `jolt:clipboard-*` only.
- New IPC channels (`jolt:pins-*`) go through the existing `handle()` sender check; every argument is validated (`checkClipId`, `checkDeviceId`, label type and length). The preload exposes functions only; `onChanged` returns an unsubscribe.
- Offline: Pin, Unpin and Pull are refused in the main process unless Netting is connected, and disabled in the UI; the page sends no non-GET (Lydia's offline spec passes).
- Note: pinned clips come back from core with their content (pins are shared by design). A hostile core is covered by Lydia's spec.

## Ruling (a): ISSUES 22
- Diagnosis: plausible but not proven in-tree. A synchronous socket write made inside Playwright's `app.evaluate` (the inspector's call frame) starving the main process's socket I/O is a believable mechanism for the observed 10 s stall, but "timers kept running while sockets stalled" is unusual and the instrumentation is not kept. Evidence is empirical: Hrongar 20 of 20 after the change (5 of 12 failed before), and my 8 of 8 parallel runs, twice.
- Changing the fakes is legitimate: they are test code, the Coder's files by the contract, loaded only unpackaged with `JOLT_FAKES=1`. In production events reach the main process from the Agent over HTTP, never from inside the main process, so the `setImmediate` does not hide an app path. The app-side changes are independent and real: relist on every stream (re)open and on `core.status` true, "reopen" forwarded to the page, picker `sync` ordering (`syncSeq`, `born`, `ended`) and the 300 ms retry. They fix genuine event-loss gaps and `t7-race.spec.ts` covers them.
- 2 s queue poll (`POLL_MS`): acceptable. One loopback GET per 2 s on the Agent, started only by `start()` and cleared by `stop()`, and `sync` is now safe to overlap. It is a safety net, not the mechanism. Nit 1 below.

## Ruling (b): ISSUES 23
- Pending pin row (item 1): acceptable, not merely test-shaped. It is the prototype's one-click move (Pin then Unpin button on the same row), rolled back with an alert on failure, replaced by the core's answer, never counted in `state().pins`, and never sent anywhere. Pending rows are built only from clips that passed `canPin`.
- One selection per section (item 2): acceptable. It keeps a row's actions while another section's row is selected, matches a list of two sections, and adds no data path. Lydia's offline spec needs it, but it is a UI choice, not a weakened check.
- Items 3 to 8 are choices, correctly marked (A). Item 8 (draft endpoint `GET /v1/peer/clips`, event `peer.clips.changed`, test hooks) is outside the SPEC core table and needs Grant's confirmation before it becomes a core requirement.

## Required changes
None.
- [Coder] none.
- [Tester] none.

## Nits (optional)
1. `picker.ts`: `ended` grows by one id per request for the life of the process; trim it (for example, drop ids older than a minute) or note it is bounded by use. Also add a line in ISSUES 22 that the diagnosis is empirical.
2. `pins.ts` `listed` is replaced per device on each list but never pruned for a device that disappears; harmless.
3. A pulled clip's content stays in page state until reload (`pulled`), even after the peer clip leaves the list. Consistent with "copy, then it is yours", but clearing it when the row goes would match "content only for the clicked clip" more tightly.
4. Keep the `setImmediate` comment in both fakes pointing at ISSUES 22, so nobody removes it as dead code.

## For Grant
- Confirm the Draft core additions in ISSUES 23 item 8 (A).
- Housekeeping: my parallel-run logs were written to `/race1-*.log`, `/race2-*.log`, `/race1.res`, `/race2.res` at the filesystem root (script slip, outside the repo); the sandbox refused my delete. Safe to remove.

Farengar (Reviewer, Team A)
