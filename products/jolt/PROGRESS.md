# Jolt — Progress

| Task | State | Notes |
|---|---|---|
| T1 Scaffold, icons, reference harness, `__jolt` hook | Done 2026-12-13 | Done (03:25Z): Vitest 37, e2e 12, Electron 5, ref 13 + 1 known prototype fail (ISSUES 5), lint/build clean; review 1 round (prototype skip removed); ISSUES 5–7 |
| T2 Fake Netting core + fake Agent, zod schemas, status pill, unreachable state | Done 2026-12-13 | Done (03:55Z): Vitest 124, e2e 17, Electron 9, ref 13 + 1 known prototype fail, lint/build clean; zod schemas, fake core + Agent (/v1, relay /v1/core/*), status pill, unreachable state; review 2 rounds (symlink escape in the fake Agent fixed, collide id plain); ISSUES 8 (Resolved), 9–10. **For Grant:** Lydia's T1 'no Collide' check now skips `src/contract/` (Planner accepted) |
| T3 Shared explorer, conflict window, live updates | Done 2026-12-13 | Done (05:21Z): Vitest 222, e2e 44, Electron 14, ref 38 + 2 known prototype fails (ISSUES 5, 13), lint/build clean; tabs with own history, address bar, sidebar, toolbar, list/grid, all Shared operations, conflict window (copy / merge / overwrite), live updates over SSE, offline per J2; review 2 rounds (click special case removed, merge/overwrite version race, upload only user-picked paths); ISSUES 13–15. **For Grant:** Lydia's `selectRow` now Ctrl-clicks folders and the T1 check allows the From label in `src/explorer/appLabels.ts` (Planner accepted); at 530 px the From/Status columns are clipped (TESTER-NOTES T3) |
| T4 This PC + Other devices, copy across, key-file warning, offline | Not started | |
| T5 `@netting/clip-filter` | Done 2026-12-13 | Done (04:22Z): clip-filter 385 tests (18 rules, 33 positive / 30 negative fixtures, privacy, repo-scan, purity, fail-closed), tsc clean; app 124; review 2 rounds (fail closed with `filter-error`, malformed input, extra-pattern bounds); ISSUES 11–12 |
| T6 Clipboard panel | Done 2026-12-13 | Done (06:04Z): Vitest 326, e2e 66, Electron 19, ref 54 + 2 known prototype fails, lint/build clean; Clipboard column (sync switch stub, type/device/app filters, Pinned + Recent, Copy, Save to Shared → /Inbox, Delete, Clear), live within 1 s over SSE, non-clean clips stripped to stubs in main and page; review 1 round passed + Planner nits (stub fields, save names, image cache); ISSUES 16–17 |
| T7 Pin / unpin, Pinned, peer pull | Not started | |
| T8 Picker, Save picker, `@netting/jolt-client`, reference host, registration | Done 2026-12-13 | Done (07:14Z): client 32 tests, tsc clean; app Vitest 424, e2e 78, Electron 29, ref 76 + 2 known prototype fails, lint/build clean; `@netting/jolt-client` (Apache-2.0), fake Agent relay (live mode, registration approval, request queue, grants), picker + Save picker windows, approval prompt, reference host; review 2 rounds (jolt token list-only, symlink-safe Local put, unsafe names refused, temp copies private); ISSUES 18 (Resolved), 19. **For Grant:** Planner decision (A) omitted grants = no write grants; picker close delay 250 ms |
| T9 Settings | Not started | |
| T9b .jolt and .zip as folders, add to a session, Update / Merge | Not started | |
| T10 Test build | Not started | |
| T11 Handoff | Not started | |
