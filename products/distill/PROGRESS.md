# Distill — Progress

| Task | State | Notes |
|---|---|---|
| T1 Scaffold, `platform`, icon, reference harness, `__distill` hook | Done 2026-12-13 | Done (13:53Z): Vitest 16, e2e 22, Electron 6, ref design 8 + app 8, lint/build/build:web clean; review 1 round PASS (7 nits for later tasks: CSP, will-redirect/permission guards, IPC sender check); ISSUES 11-17. **For Grant:** 44 px collapsed strip (ISSUES 11); full-width header vs design's sidebar header (ISSUES 13) |
| T2 Note model: front-matter, ULID, title rules, Obsidian parse | Done 2026-12-13 | Done (14:12Z): Vitest 306, e2e 22, Electron 6, ref design 8 + app 8, lint/build/build:web clean; byte-exact front-matter edits (byte-level splice; 3000-note fuzz in review), ULID, title/file-name rules, Obsidian parse, 50 invented fixtures incl. an Obsidian vault; review 2 rounds (collide id plain, reserved names before the first dot, invalid UTF-8 kept); ISSUES 18 (Resolved), 19. **For Grant:** Lydia's T1 no-Collide check skips `src/model/` (Planner accepted, Jolt precedent); `con.txt` → `con_.txt` (A); ISSUES 19 nit 4 (invalid YAML front-matter + first save) |
| T3 Libraries and store, watcher, Netting contract + fake server, trash, no-host mode | Parked 2026-12-13 | **Parked** (14:24Z) on `distill/T3-store` (ad30ec7): tests db64415 + Planner-approved test fix 806bc1a (ISSUES 20, Resolved); build c8089b5/c992aa5/a264b66 (store Local + Shared, Netting contract, fake Netting server, libraries, sidebar rows, `libraries`/`syncState` in `state()`); Vitest 362/362, e2e 22, Electron 7, lint/build clean. **Review r1: CHANGES REQUESTED** (`reviews/T3-review-r1.md`): 4 must-fix in the Local adapter (symlink escape out of the library root; `.obsidian/` protection case-sensitive; watcher reports own move/delete of `.assets/` as external; external edit reported as `create` not `change`). Round 2 is the last allowed. ISSUES 21–22 deferred (A) |
| T4 Sidebar, badges, Share / Make local, Jolt-link warning | Not started | Must |
| T5 Live-preview editor, tabs, Source toggle, autosave, paste image | Not started | Must |
| T6 Links, backlinks, tags, Properties, Outline, rename updates links | Not started | Must |
| T7 Search, quick open, filters | Not started | Must |
| T8 Sync, conflicts, offline queue, Jolt conflict window (fake) | Not started | Must |
| T14 Settings, status bar, sync pill | Not started | Must |
| T9 Integrations (Jolt, Collide, Frag) | Not started | Stretch |
| T10 Distill actions, AI through Netting core, AI notes | Not started | Stretch |
| T12 Handwriting (Excalidraw) | Not started | Stretch |
| T13 Web build for Hoard | Not started | Stretch |
| T16 Audio recorder + transcription (fake) | Not started | Stretch |
| T15 Test build (Linux) and handoff | Not started | Last |
| T11 Node map | Later run | O14 |
