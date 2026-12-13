# Jolt — Run 1 Handoff (`jolt/run`)

Updated 2026-12-12: Grant answered J1–J12 (`SPEC.md`, "Decisions J1–J12"; these replace the recommended defaults recorded earlier the same day). **Board approved** (Grant 2026-12-12, "use the recommended defaults"; T9b added by Grant's Jolt chat the same day) and **ready for the run queue** (`docs/run-queue.md`, item 3). The run cuts `tickets/T1.md`–`T11.md` (with T9b), `PLAN.md`, `PROGRESS.md`, `ISSUES.md` and `TESTER-NOTES.md` from `SPEC.md` at its start.

- **Start (UTC):** 2026-12-13 03:04Z (Saturday 2026-12-12 9:04 PM Central) · Planner (Irileth), Jolt Run 1 from the run queue · **Stop starting new tasks:** queue rules (`docs/run-queue.md`): agents run 9:00 PM – 9:00 AM Central, no new task after 8:30 AM, park and push at a usage limit (replaces the 4 h 15 min rule here and in `SPEC.md`).
- **Branch:** `jolt/run`, cut from Grant's newest session branch (`origin/claude/lucid-ritchie-pz7zrd` or newer) plus `origin/frag/run`. Task branches `jolt/T<n>-<slug>` (A). One draft pull request into `development` at the end. Grant merges.
- **Task loop:** `SPEC.md` "Run brief" (Lydia tests first → Hrongar builds → Farengar reviews → Lydia tests). Models: queue rules: Planner and Coder Opus 5.5, Tester and Reviewer Sonnet.
- **Starting state:** no Jolt code. No Netting core or Agent code in the repository; they are built after Jolt in `products/netting/core/` and `products/netting/agent/` (J9). Run 1 builds against fakes of both.
- **Must-have:** T1, T2, T3, T5, T6, T8. Stretch: T4, T7, T9, T9b, T10.

## Board

| ID | Task | Result |
| --- | --- | --- |
| T1 | Scaffold from the Collide shell + flame icons + reference harness + `__jolt` hook | Done (03:25Z): Vitest 37, e2e 12, Electron 5, ref 13 + 1 known prototype fail (ISSUES 5), lint/build clean; review 1 round (prototype skip removed); ISSUES 5–7 |
| T2 | Fake Netting core + fake Agent (`/v1` contracts), zod schemas, status pill, unreachable state | Done (03:55Z): Vitest 124, e2e 17, Electron 9, ref 13 + 1 known prototype fail, lint/build clean; zod schemas, fake core + Agent (/v1, relay /v1/core/*), status pill, unreachable state; review 2 rounds (symlink escape in the fake Agent fixed, collide id plain); ISSUES 8 (Resolved), 9–10. **For Grant:** Lydia's T1 'no Collide' check now skips `src/contract/` (Planner accepted) |
| T3 | Shared explorer (prototype layout), conflict window, live updates | Done (05:21Z): Vitest 222, e2e 44, Electron 14, ref 38 + 2 known prototype fails (ISSUES 5, 13), lint/build clean; tabs with own history, address bar, sidebar, toolbar, list/grid, all Shared operations, conflict window (copy / merge / overwrite), live updates over SSE, offline per J2; review 2 rounds (click special case removed, merge/overwrite version race, upload only user-picked paths); ISSUES 13–15. **For Grant:** Lydia's `selectRow` now Ctrl-clicks folders and the T1 check allows the From label in `src/explorer/appLabels.ts` (Planner accepted); at 530 px the From/Status columns are clipped (TESTER-NOTES T3) |
| T4 | This PC + Other devices, copy across, key-file warning, offline state | Done (08:58Z): Vitest 528, e2e 125, Electron 33, ref 90 + 2 known prototype fails, client 32, lint/build clean; This PC tree (whole PC minus protected folders, through the Agent), Other devices (peer list/file, read only, last-known offline), copy across by drag and toolbar, Shift/Cut move with confirm, name clash, key-file warning J8 (also Add files), Replace sends the old version to Trash, offline J2; review 2 rounds; ISSUES 20–22. **For Grant:** folders open from the Name cell or double-click (changes T3); Lydia's two offline tests select one row (Planner accepted); event-loss race ISSUES 22 (fixed in T7) |
| T5 | `@netting/clip-filter` with synthetic fixtures | Done (04:22Z): clip-filter 385 tests (18 rules, 33 positive / 30 negative fixtures, privacy, repo-scan, purity, fail-closed), tsc clean; app 124; review 2 rounds (fail closed with `filter-error`, malformed input, extra-pattern bounds); ISSUES 11–12 |
| T6 | Clipboard panel: history, filters, blocked stubs, Save as file | Done (06:04Z): Vitest 326, e2e 66, Electron 19, ref 54 + 2 known prototype fails, lint/build clean; Clipboard column (sync switch stub, type/device/app filters, Pinned + Recent, Copy, Save to Shared → /Inbox, Delete, Clear), live within 1 s over SSE, non-clean clips stripped to stubs in main and page; review 1 round passed + Planner nits (stub fields, save names, image cache); ISSUES 16–17 |
| T7 | Pin / unpin + Pinned section + peer pull | Done (10:13Z): Vitest 565, e2e 152, Electron 36 (twice), ref 98 + 2 known prototype fails, client 32, lint/build clean; Pin (optional label) / Unpin, Pinned section on every PC, Other PCs with Pull (content only after Pull), masked pins refused at every layer, offline J2; ISSUES 22 race fixed (fakes emit on next tick; relist on stream reopen; picker queue safety read), 8/8 parallel runs clean; review 1 round + Planner nits; ISSUES 22 (Resolved), 23. **For Grant:** Lydia removed the T6 test 'Pin is disabled until T7' (Planner accepted); draft core additions `GET /v1/peer/clips`, `peer.clips.changed` |
| T8 | Picker + Save picker + `@netting/jolt-client` + reference test host + app registration | Done (07:14Z): client 32 tests, tsc clean; app Vitest 424, e2e 78, Electron 29, ref 76 + 2 known prototype fails, lint/build clean; `@netting/jolt-client` (Apache-2.0), fake Agent relay (live mode, registration approval, request queue, grants), picker + Save picker windows, approval prompt, reference host; review 2 rounds (jolt token list-only, symlink-safe Local put, unsafe names refused, temp copies private); ISSUES 18 (Resolved), 19. **For Grant:** Planner decision (A) omitted grants = no write grants; picker close delay 250 ms |
| T9 | Settings: Netting address, enrolment, denylist, clip limits | Done (11:35Z): Vitest 720, e2e 218, Electron 46, ref 98 + 2 known prototype fails, client 32, lint/build clean; Settings view (Netting, Device, Clipboard, Appearance, About), one Save all-or-nothing, loopback-only Agent address with live switch, enrolment code never stored, denylist editor with locked defaults, clip limits 5–15 / 50–250 MB enforced by the Agent; review 2 rounds (hint overlap, address+denylist save); ISSUES 24. **For Grant:** Lydia fixed two T9 test defects (Planner accepted) |
| T9b | .jolt and .zip open as folders; add photos/snips to a session; Update / Merge | Done (12:52Z): format 123 tests, tsc clean; app Vitest 731, e2e 238, Electron 48, ref 98 + 2 known prototype fails, client 32, lint/build clean; `@netting/jolt-format` (Apache-2.0: read/write, manifest schema, addEntries, mergeJolt, export stub, zip-slip/bomb/name guards, writer limits), .jolt/.zip open as folders (generic read-only), Add photos / Add snip into app sessions, Update / Merge (replaced version kept in Trash, create-only write); review 2 rounds; ISSUES 25. **Open:** one unexplained flake in the T9b 'Update, mine newer' e2e (1 in 3 full runs, passes alone 20/20; TESTER-NOTES T9b) |
| T10 | Test build (offline installer) | Not started |
| T11 | Handoff | Not started |

## For Grant before the run

- ~~Approve the board and set the models~~: done 2026-12-12 (above).
- **Icons:** the flame set in `design/app-icons/Jolt/` (draft) is used as is (A); never redrawn unless Grant says so.
- **Picker:** not redlined yet; Run 1 builds the first-pass layout unless you redline it first.
- **Scheduled task:** Jolt is item 3 in `docs/run-queue.md`; the run-queue scheduled task starts it.

## Run log

- 03:04Z: `jolt/run` cut from `claude/netting-handoff` (eeba4cd) + `origin/frag/run` (merge d105df9, no conflicts); push check passed.
- Run files written: `PLAN.md` (order T1 → T2 → T5 → T3 → T6 → T8 → T4 → T7 → T9 → T9b → T10 → T11), `PROGRESS.md`, `ISSUES.md` (1–4, (A)), `TESTER-NOTES.md`, `tickets/T1.md`–`T11.md` + `T9b.md`.

## Next step

T1 (scaffold).
