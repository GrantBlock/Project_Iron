# Distill — Progress

| Task | State | Notes |
|---|---|---|
| T1 Scaffold, `platform`, icon, reference harness, `__distill` hook | Done 2026-12-13 | Done (13:53Z): Vitest 16, e2e 22, Electron 6, ref design 8 + app 8, lint/build/build:web clean; review 1 round PASS (7 nits for later tasks: CSP, will-redirect/permission guards, IPC sender check); ISSUES 11-17. **For Grant:** 44 px collapsed strip (ISSUES 11); full-width header vs design's sidebar header (ISSUES 13) |
| T2 Note model: front-matter, ULID, title rules, Obsidian parse | Done 2026-12-13 | Done (14:12Z): Vitest 306, e2e 22, Electron 6, ref design 8 + app 8, lint/build/build:web clean; byte-exact front-matter edits (byte-level splice; 3000-note fuzz in review), ULID, title/file-name rules, Obsidian parse, 50 invented fixtures incl. an Obsidian vault; review 2 rounds (collide id plain, reserved names before the first dot, invalid UTF-8 kept); ISSUES 18 (Resolved), 19. **For Grant:** Lydia's T1 no-Collide check skips `src/model/` (Planner accepted, Jolt precedent); `con.txt` → `con_.txt` (A); ISSUES 19 nit 4 (invalid YAML front-matter + first save) |
| T3 Libraries and store, watcher, Netting contract + fake server, trash, no-host mode | Done 2026-12-13 | Done (19:08Z): Vitest 378, e2e 22, Electron 7 (xvfb), ref design 8 + app 8, lint/build/build:web clean (423 total, 0 skipped); store Local + Shared, Netting contract + fake server, watcher, trash, no-host mode; review 2 rounds (r1: symlink escape, `.obsidian` case, watcher echo of `.assets/`, `create` vs `change`; r2 PASS); ISSUES 20 (Resolved), 21, 23–25 deferred (A). **For Grant:** defer should-fix 5+6 together (row 21, next write IPC bundles `src/store`); `normPath` refuses `:` and trailing dot/space on every platform (row 25) |
| T4 Sidebar, badges, Share / Make local, Jolt-link warning | Not started | Must |
| T5 Live-preview editor, tabs, Source toggle, autosave, paste image | Done 2026-12-13 | Done (20:51Z): Vitest 439, e2e 87, Electron 21 (xvfb), ref design 17 + app 17, lint/build/build:web clean (581 total, 0 skipped); CodeMirror 6 live preview, tabs, Source toggle, toolbar, autosave 400 ms through the store, paste/drop into `.assets/`, rename question, Changed-on-disk banner, close/quit flush; main process now runs the T3 store (ISSUES 21) with sender checks and a CSP; review 2 rounds (r1: quit loses edits, tab close drops unsaved text, CRLF rewritten; r2 PASS); Planner-approved test fix ISSUES 26; ISSUES 27–36 (A). **For Grant:** ISSUES 27 (marks show after the first cursor move), 28 (split is a stub), 32 (second close after a failed save loses the text), 33 (no confirm dialog), 34 (mixed line ends take the majority), 35 (IPC create/write extension and size limit for T15), 36 (CSP allows Google Fonts until T15 self-hosts them) |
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
