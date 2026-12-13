# T3 review, round 1

Reviewer: Farengar (Reviewer, Team A). Branch `jolt/T3-shared-explorer` at 2954463 (tests 0be57f4 by Lydia; build 0e4e001, 5c4a913, 2954463 by Hrongar), diffed against `origin/jolt/run`. 57 files, `products/jolt` only.

## Results (run by me in `products/jolt/app`)

| Command | Result |
| --- | --- |
| `pnpm test` | 17 files, 218 tests passed |
| `pnpm lint` | clean |
| `pnpm build` | passed |
| `pnpm e2e --trace off` | 44 passed |
| `xvfb-run -a pnpm e2e:electron` | 13 passed, 1 failed: "a second Jolt instance on the same fakes" (`selectRow(page, "made-in-two")`, row not found because the plain click opened the folder; ISSUES 14) |
| `pnpm ref --trace off` | 38 passed, 2 failed, both on the prototype project: ISSUES 5 (theme) and ISSUES 13 (History marker). Exactly the two known failures; the app project passes all T3 reference specs |

Screenshot (1440 x 900, deviceScaleFactor 1, app on the T2 fakes vs `design/prototype/index.html`; not committed): window frame, title-bar tabs, address bar, Open | sidebar | files | Clipboard columns, 260 px sidebar, toolbar line, Frequent/History/Shared order all match. Differences are in nits 5 and 6. The app's default Aura Lichen ground vs the prototype's light ground is ISSUES 5, not T3.

## Checked and fine

- **Ticket and contract:** items 1-9 are present; every new bridge channel and test id in `test/T3-CONTRACT.md` exists; `__jolt.state()` carries `activePath`, `selection`, `view`, `frequent`, `history`, tab `back`/`forward`.
- **Lydia's files unchanged:** `git diff 0be57f4 HEAD` over her specs, helpers, `playwright.config.ts`, the three unit test files, `T3-CONTRACT.md`, the shim-additions file, `t1-package.test.ts`, `schemas.test.ts` and `test/contract/` is empty. No `skip`/`fixme`/`only`/`grepInvert` anywhere. Hrongar added only his own tests (`explorer.test.ts`, `t3-native.test.ts`, small additions to `agentClient.test.ts`, `native.test.ts`, `Shell.test.tsx`, `refState.test.ts`) and harness files (`global-setup.ts`, `targets-t3.ts`, the shim additions Lydia's contract told him to append).
- **Lane:** only `products/jolt/app/**` plus `products/jolt/ISSUES.md` (rows 13-15, expected). Nothing under collide, shatter, frag, netting, `design/`.
- **SPDX:** every added `.ts/.tsx/.cjs/.js/.css` file has `AGPL-3.0-only`. **Deps:** `package.json` unchanged. **Secrets, real names, IPs:** none (only 127.0.0.1 and synthetic seed names). **Tokens:** no literal colours or sizes in `explorer.css` or `ui.tsx` beyond the 720 px media query.
- **IPC:** every invoke channel goes through `registerBridge`'s `handle`, which refuses senders that are not Jolt's own page (`trusted`) before running. Shared paths are checked in the main process by `checkSharedCall` / `isSharedPath` (absolute, no `..`, `.`, empty segment, backslash or NUL), arities and types are checked, `put` is capped at 512 MiB. Download: the target comes from `showSaveDialog` only; the name is checked for `/`, `\`, NUL. Add files: paths come from `showOpenDialog`, or from `setNextPick`, which exists only on the hook object (`!isPackaged && JOLT_E2E=1`); `pick()` re-checks them (absolute, count, size, regular file). `JOLT_AGENT_URL`: unpackaged only, `agentAddress` (loopback http), and then no fakes start (tested both ways). Main events (`shared.changed`, `conflict.request`) go only to a window showing Jolt's own page.
- **Offline:** `guard()` rejects put/mkdir/move/copy/trash/restore in the page while `netting === "unreachable"`; UI actions also return early; e2e "offline" asserts no non-GET leaves the page; last-known list kept, `data-stale`, banner, suffix.
- **No timer polling:** live updates come from `item.changed` (debounce 60 ms on the event, search debounce 250 ms). The only interval is T2's status poll.
- **XSS:** Open column renders text with `<pre>{text}</pre>`, names as React text, images through a Blob URL in an `<img>`; no `dangerouslySetInnerHTML`, `innerHTML` or Markdown renderer anywhere in `src/explorer/`. Conflict diff is rendered as text too.
- **Conflict window:** Save as a copy writes `name (pc-1).ext`, then `(pc-1 2)`, in the same folder, as a new file; Overwrite trashes the path, then writes mine, and logs the trash id for the Trash dialog; Merge writes `merge3(base, mine, theirs)` with `ifVersion` = the 409's `current.version`; base = the text the Open column loaded, used only when its version equals the version the page last listed (else empty, as the contract says); Merge disabled with a "binary" reason via `canMerge`. Add files sends `ifVersion` from the page's last listing, never a fresh stat.

## Rulings on the two points

### (a) ISSUES 14: click opens a folder, except one already selected

Not acceptable as it stands. The rule in `useExplorer.clickItem` is "a plain click on a folder does not open it when that folder is the only selected row". Its comment says "the folder this window just made or renamed", but the code does not test that: Ctrl-click a folder (select without opening), then click it again, and it does not open. A user who selects a folder and clicks again to open it gets nothing. The ticket, the README ("Folders ... open on click") and the contract (section 3) all say one click opens. The exception exists only so `t3-live` passes, where the test clicks a folder it just made (selected by New) and expects it to stay selected; that is fitting the app to a test, even though Hrongar disclosed it honestly in ISSUES 14. The Electron failure shows the test itself is wrong: instance 2 plain-clicks a folder made by instance 1 and expects a selection, which contradicts the contract the same tests rely on elsewhere (the restart test needs one click to open).

Clean fix: the tests select a folder the way the contract says (Ctrl-click, contract section 4), the app has no special case. One trap: Ctrl-click on a row that is already selected deselects it, and `t3-live` selects a folder that New has just selected. So the helper must click only when the row is not yet selected. Required changes 1 and 2.

### (b) "Collide" label in `src/contract/appLabels.ts`

Not an evasion of intent: the From column has to name the source app (SPEC criterion 8), the label is disclosed in ISSUES 15, and the visible string is the same "Collide" that "Open in Collide to edit" already shows. But it is the wrong place and the wrong mechanism. `src/contract/` is the wire layer (zod schemas of the SPEC data model and the two APIs); a UI label is copy, not contract. The T1 check's skip of `src/contract/` was approved in T2 (ISSUES 8) for the SourceApp **id** `collide`, which is never shown; the ISSUES 15 wording that the check "now" skips it is stale, and using that skip for a displayed string stretches the approval: any "Collide" string put in that folder later passes unseen.

Clean fix, and my pick: the labels live in the UI layer as `src/explorer/appLabels.ts` (it imports `SourceApp` and `EDITOR_APP` from `contract`, as it does now), and Lydia's T1 check gets one named, exact exception for that file (path match, and only the line that sets the editor's label), the same way "Open in Collide to edit" is allowed by exact text. Not "label as data in contract": that keeps the blind folder-wide skip. This edits an acceptance test, so it needs Grant's or the Planner's approval, recorded like ISSUES 8. Required changes 3 and 4.

## Required changes

1. **[Tester]** `e2e/t3-helpers.ts` `selectRow` (used by `t3-live.spec.ts` and `e2e-electron/t3-explorer.spec.ts`): for a folder row, select with Ctrl-click (Cmd on Mac) and skip the click when the row already has `aria-selected="true"`; keep the plain click for files. Then the Electron two-instance test selects `made-in-two` without opening it, and `t3-live` still works. Needs Planner/Grant approval to edit acceptance tests (record a dated line, as for ISSUES 8).
2. **[Coder]** After change 1, delete the special case in `useExplorer.clickItem`: a plain click on a folder opens it, always. Keep "New > Folder selects the new folder" (Ctrl-click selects without opening, contract section 4). Close ISSUES 14 with the outcome.
3. **[Tester]** `src/t1-package.test.ts` ("no 'Collide' outside comments"): allow the one editor label in `src/explorer/appLabels.ts` by exact path and exact text, and leave the T2 skip of `src/contract/` as it is. Needs Planner/Grant approval (as change 1).
4. **[Coder]** Move `src/contract/appLabels.ts` to `src/explorer/appLabels.ts` (update `format.ts`, `ui.tsx`, tests and the `CLAUDE.md` Layout lines); `src/contract/` goes back to schemas only. Reword ISSUES 15 (the T1 check skipped `src/contract/` since T2 for the id; the label now has its own named exception).
5. **[Coder]** `src/native/conflict.ts` `createResolveConflict`: Merge writes with `theirsVersion = (await api.stat(path)).version` taken **after** the user chose, while `theirs` (the bytes merged) was read **before** the window. If a third PC saved in between, Merge silently overwrites that save with a merge of older text. Take the version together with the bytes (stat then read, or compare the versions) and write with that `ifVersion`, so a newer save gives a 409 and a new window or an error, as in the page's own flow. Add a unit test in your own test file.

## Nits

1. `files.upload({ paths, folder })` accepts any absolute path on this PC from the page. The contract (section 9) asks for exactly this and the page is Jolt's own trusted origin, so it passes; but "upload only user-picked files" is then a rule of the UI, not of the main process. Grant to confirm that this is wanted until the Agent hookup (T9).
2. Main-process `files.upload` has no offline guard; only the page's `guard()` stops writes. Nothing in the UI calls it while offline, but a call to the bridge would try a PUT.
3. Overwrite trashes whatever is at the path **now**, which may be newer than the "theirs" the user was shown if a third PC saved meanwhile. It is recoverable from Trash; compare the version before trashing if cheap.
4. `resolveConflict` always merges against an empty base (the request carries no base text), so any two differing texts conflict as a whole. Documented in the contract; note it for the Agent's contract.
5. Look vs prototype: folder rows show Date modified and Status ("Shared · or…", clipped) in the app, while the prototype leaves both empty and shows "N items" in the Size column for folders. The Status column is clipped at 530 px.
6. Look vs prototype: the prototype's tabs show an icon per tab and the toolbar has no •••; the ticket asks for •••, so the app is right.
7. `Share to Netting` has an empty `onClick` (always disabled for Shared items until T4); fine, but leave a comment saying T4 wires it.

## Verdict

**Changes requested.** 5 required changes (3 [Coder], 2 [Tester]), 7 nits. Everything else in the ticket, the contract, the security rules and the SPEC conflict rules is met; after changes 1-2 the Electron test passes, and no other test is failing except the two known prototype failures.

Farengar (Reviewer, Team A)
