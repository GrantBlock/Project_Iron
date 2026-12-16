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
| T10 | Test build (offline installer) | Done (13:31Z): final suites (Lydia) format 123 / tsc clean, client 32, app Vitest 741, e2e 238 (twice, no failures), Electron 48, ref 98 + 2 known prototype fails, lint/build clean; `pnpm dist`, `dist:offline` and `dist:offline:demo` (packaged fakes only in the demo build and only with `--jolt-demo`, 'Demo data' badge); Linux unpacked build starts (normal and demo), output not kept; T9b flake fixed in the test (ISSUES 27); review passed (code only). **No Windows build** (Grant's check, TESTER-NOTES T10); ISSUES 26 |
| T11 | Handoff | Done (13:31Z): stop note, PROGRESS, ISSUES 1–27, TESTER-NOTES; one draft pull request jolt/run → development; morning report on issue #2 |

## For Grant before the run

- ~~Approve the board and set the models~~: done 2026-12-12 (above).
- **Icons:** the flame set in `design/app-icons/Jolt/` (draft) is used as is (A); never redrawn unless Grant says so.
- **Picker:** decided 2026-12-14: no separate picker window; host apps open the full Jolt app with Open in <host> (prototype screen 3). T8's Picker and Save picker windows need a decision on rework timing and the Save variant (SPEC Still OPEN).
- **Scheduled task:** Jolt is item 3 in `docs/run-queue.md`; the run-queue scheduled task starts it.

## Run log

- 03:04Z: `jolt/run` cut from `claude/netting-handoff` (eeba4cd) + `origin/frag/run` (merge d105df9, no conflicts); push check passed.
- Run files written: `PLAN.md` (order T1 → T2 → T5 → T3 → T6 → T8 → T4 → T7 → T9 → T9b → T10 → T11), `PROGRESS.md`, `ISSUES.md` (1–4, (A)), `TESTER-NOTES.md`, `tickets/T1.md`–`T11.md` + `T9b.md`.

## Stop note (2026-12-13 13:35Z, 7:35 AM Central, Planner)

- **Board complete:** T1–T11 and T9b are all squash-merged into `jolt/run`. That covers every must-have (T1, T2, T3, T5, T6, T8) and every stretch task (T4, T7, T9, T9b, T10). Every task had tests first (Lydia, Sonnet), a build (Hrongar, Opus), a review (Farengar, Sonnet; 1–2 rounds, never more than 2) and a retest. No usage limit was hit.
- **Rules kept:** no real Claude Code CLI calls, no Windows builds, nothing merged into `development` or `main`, no force-pushes, no branches deleted.
- **Final suites (T10, Lydia):**
  - `app`: Vitest 741 (48 files), browser e2e 238 (two runs, no failures), Electron e2e 48, lint and build clean.
  - `pnpm ref`: 98 passed plus the 2 known prototype failures, ISSUES 5 (theme) and ISSUES 13 (pinned marker in History). Both are differences between the prototype and the spec, and the specs are not skipped.
  - Packages: `clip-filter` 385, `client` 32, `format` 123.
  - The Linux unpacked build starts, in both the normal and the demo flavour.
- **Packages:** `app/` is AGPL-3.0-only. `clip-filter/` (`@netting/clip-filter`), `client/` (`@netting/jolt-client`) and `format/` (`@netting/jolt-format`) are Apache-2.0. Every dependency is from Collide's list: zod, fflate and Collide's dev tools.
- **Blocked:** nothing.
- **Test edits accepted by the Planner (Grant, please confirm).** None of them weakens a limit.
  - The T1 "no Collide" check skips `src/contract/` (T2, ISSUES 8) and allows the From label in `src/explorer/appLabels.ts` (T3).
  - `selectRow` Ctrl-clicks folders (T3, ISSUES 14).
  - Two T4 offline tests select one row (ISSUES 21).
  - T7 removed the T6 test "Pin is disabled until T7".
  - Two T9 test defects were fixed (ISSUES 24).
  - The T9b Update test was changed to Grant's rule "replaced version kept".
  - A T9b flake was fixed in the test (ISSUES 27).
- **(A) decisions for Grant** (details in `ISSUES.md`):
  1. The prototype is warm stone and the app is Aura Lichen (J12) (ISSUES 5). The pinned marker shows only in Frequent (ISSUES 13).
  2. Placeholder ports: Agent 3800, core 3810 (ISSUES 2). Icon sets (ISSUES 3).
  3. Merge for a plain file is a three-way line merge with conflict markers (ISSUES 4). Update for a .jolt keeps the replaced version in Trash, because there is no history store yet, and writes create-only (ISSUES 25). The real core needs a create-only PUT.
  4. Clip filter: the default denylist, a `filter-error` result on any internal error, and the extra-pattern limits (ISSUES 11–12). Stubs carry placeholder size and sha256 values (ISSUES 17).
  5. App registration: an app that registers without grants gets no write grants, and Jolt's own token can only list. The picker closes 250 ms after an answer (ISSUES 19). The real Agent (J9) must authenticate the Jolt-facing endpoints.
  6. Folders open from the Name cell or a double-click, which changes the T3 wording. Replace sends the old version to Trash. New local folders use a `.jolt-new-folder` placeholder until the Agent gets `POST /v1/local/mkdir` (ISSUES 21).
  7. Draft core and Agent additions: `GET /v1/peer/list`, `GET /v1/peer/file`, `GET /v1/peer/clips`, `peer.clips.changed`, Agent `/v1/jolt/pin|unpin`, `/v1/settings/clips` and `/v1/enrol/code` (ISSUES 20, 23, 24).
  8. Settings: the Settings button sits beside Appearance, with one Save. The extra-patterns editor is left to J9. If the user saves custom limits and then saves the defaults again, the limits are not re-sent after a restart (ISSUES 24).
  9. Archives are capped at 512 MiB, and Add photos takes at most 20 images at a time (ISSUES 25).
  10. The demo installer flavour shares the real app's appId and `%APPDATA%\Jolt` (ISSUES 26). Farengar suggests a separate "Jolt Demo" user-data folder.
  11. Branches: other `claude/*` branches with unmerged commits were not merged (ISSUES 1).
- **Grant's Windows checks:** listed in `TESTER-NOTES.md` per task, T1–T10. They include the installer, the real clipboard, a real drag from Explorer, the Recycle Bin and the picker staying on top.

## Grant's answer (2026-12-13)

- **Accepted** (Grant 2026-12-13, "Yes, accept"): every (A) decision and every Planner-accepted test edit in the stop note above. Recorded in `docs/agentic-dev-plan.md`.
- **Windows checks:** Grant tests this week (`TESTER-NOTES.md`).
- **Still open:** demo installer user-data folder (ISSUES 26); other unmerged `claude/*` branches (ISSUES 1).

## Grant's answers (2026-12-14, ElevenLabs voice Q&A call)

- **Demo installer folder (ISSUES 26):** separate "Jolt Demo" user-data folder (next-run ticket T12).
- **Flame icons:** final. Grant sent `Jolt_icon_pack.zip` in chat (2026-12-14); it is byte-identical to `design/app-icons/Jolt/` (white-on-flame and black-on-transparent), so the set is used as is and is no longer Draft.
- **Picker: not approved** (Grant, chat 2026-12-14, after seeing screenshots). Apps use the **full Jolt app**, which offers **"Open in <requesting app>"** for the selection; the **clipboard is the only part embedded** in other apps (next-run ticket T13; save flow and two other points asked there).

## Next step

Grant: review the draft pull request `jolt/run` → `development`, answer the (A) list above, try the Windows checks. Next queue item: Distill Run 1 (`docs/run-queue.md`, item 4a).

# Jolt — Run 2 (`jolt/run2`)

- **Start (UTC):** 2026-12-16 07:47Z (Wednesday 1:47 AM Central) · Planner (Irileth), Jolt Run 2 from the run queue (Grant 2026-12-15, "Approve Jolt Run 2") · **Stop starting new tasks:** 8:30 AM Central (14:30Z); finish by 9:00 AM; the board may continue on later nights. After this run the queue pauses until Mon 2026-12-21 9:00 PM Central.
- **Branch:** `jolt/run2` from `origin/development` + `origin/claude/epic-ride-cccqra` (prototype v2, picker decision) + `origin/claude/wizardly-mccarthy-8aivw6` (run-queue approval). Task branches `jolt/R2-<n>-<slug>`.
- **Board, checks and order:** `RUN2.md` (R2-1 … R2-8).

## Run 2 stop note (2026-12-16 10:55Z, 4:55 AM Central, Planner)

- **Board complete:** R2-1 … R2-8 are squash-merged into `jolt/run2`, with every Must (R2-1, R2-2, R2-3, R2-4, R2-8) and every Should (R2-5, R2-6, R2-7). Each task had tests first (Lydia, Sonnet), a build (Hrongar, Opus 5.5), a review (Farengar, Sonnet; 1 round each) and a retest. No usage limit was hit. Results and run log: `RUN2.md`.
- **Rules kept:** no real Claude Code CLI calls, no Windows builds, nothing merged into `development` or `main`, no force-pushes, no branches deleted, work inside `products/jolt/`.
- **What changed for Grant:**
  - **Open from another app (R2-2):** a host's `pick` opens a new tab in the full Jolt app at its start folder (new optional `PickRequest.start`), with the orange bar, dimmed files and **Open in <host>** in the bar and at the foot of Open; Cancel or the tab's ✕ returns `cancelled`. A clean clip can be sent from This PC's clipboard rows.
  - **Save to Jolt (R2-3):** a host's `save` opens a tab (default Shared `/Inbox`) with a **Save here** bar and a name field; it saves into the folder on screen (Shared or This PC). The separate Picker and Save picker windows are gone.
  - **Demo installer (R2-4, T12):** "Jolt Demo" appId, productName, user-data folder and taskbar id.
  - **Clipboard (R2-5), conflict window (R2-6), Netting offline switch (R2-7, demo only):** as prototype v2.
- **Final suites (Lydia):** format 123, clip-filter 385, client 35 (tsc clean), app Vitest 818, lint and build clean, browser e2e 284/284 (second full run; the first stopped at one flake, ISSUES 34), `pnpm ref` 120 + the 2 known prototype failures (ISSUES 5, 13), Electron e2e 58.
- **Test edits accepted by the Planner (Grant, please confirm; none weakens a check):** R2-1 reference specs accept v2 wording and select the first clean row (filter allowance prototype-only); T8 picker specs moved to the full-app flow (T13, Grant-approved); T10 demo-config test excludes `appId`/`productName` (ISSUES 28); R2-3 typed casts and sorted names (ISSUES 32); T7 offline header expects `· offline` (ISSUES 33).

## For Grant (local testing of Jolt; the queue pauses until Mon 2026-12-21 9:00 PM Central)

Checklist: `TESTER-NOTES.md`, "Run 2". Decisions:

1. **Open in <host> and sources (ISSUES 30):** a file outside the request's sources (e.g. a Shared file for a host that asked only for clipboard/recent) keeps Open in enabled and is refused with an alert when sent. (A) keep, or disable the button?
2. **R2-2 (A) choices (ISSUES 30):** answers cross as references and Jolt re-reads the file; files on other PCs or inside `.jolt`/`.zip` can't be sent; clip Open in only on This PC rows (not pinned); a `start` that can't be listed opens the Shared root; `multiple` sends the first item's `localPath`.
3. **R2-3 (A) choices (ISSUES 32, R2-3-CONTRACT section 7):** `/Inbox` created when missing; save refused inside `.jolt`/`.zip`, on Other devices, offline, for unsafe or >255-character names; a failed save keeps the bar.
4. **Demo installer (ISSUES 28 (1)):** shortcuts and the Apps entry still read "Jolt"; change to "Jolt Demo"?
5. **Clipboard (ISSUES 33, R2-5):** keep the extra App filter beside All PCs, or drop it? Approve the toast "Cleared this PC's clip history · pins kept" (copied from the prototype)?
6. **Conflict window (R2-6):** the window no longer shows the folder path (v2 shows only the name); and the plain-file window keeps Cancel first (the prototype has none). OK?
7. **Offline switch (R2-7):** shown only in the demo build and on fakes (A). OK?
8. Still open from Run 1: other unmerged `claude/*` branches (ISSUES 1); prototype theme vs Aura Lichen and the History pin marker (ISSUES 5, 13; still differ in v2).

## Run 2 next step

Draft pull request #28 `jolt/run2` → `development`; sprint summary on issue #2 (2026-12-16). Grant: review PR #28 and the For Grant list, then test Jolt locally (`TESTER-NOTES.md` "Run 2"). The run queue starts nothing until Mon 2026-12-21 9:00 PM Central.
