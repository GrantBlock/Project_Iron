# Distill — Run 1 Handoff (`distill/run`)

- **Start (UTC):** 2026-12-13 13:34Z (Sunday 7:34 AM Central) · Planner (Irileth), Distill Run 1 from the run queue (`docs/run-queue.md`, item 4a). This first session is short: no new task after 14:30Z (8:30 AM Central), finish by 15:00Z (9:00 AM Central). Later nights resume from this file.
- **Stop rule:** queue rules (`docs/run-queue.md`): agents run 9:00 PM – 9:00 AM Central, no new task after 8:30 AM, park and push at a usage limit. These replace the spec's 4 h 15 min rule (A).
- **Branch:** `distill/run`, cut from `claude/irileth-netting-host-install` (c349330, the queue's planning branch) plus `origin/jolt/run` (merge 8606f1d; conflicts in `docs/agentic-dev-plan.md` kept both sides, `docs/run-queue.md` row 6 taken from `jolt/run`). Task branches `distill/T<n>-<slug>`, squash-merged by the Planner. One draft pull request into `development`. Grant merges.
- **Task loop:** `SPEC.md` "Task loop" (Lydia tests first → Hrongar builds → Farengar reviews → Lydia retests). Models: Coder Opus 5.5; Tester and Reviewer Sonnet.
- **Starting state:** no Distill code. Netting core, the Netting Agent and Jolt's conflict window are faked (contract + fake server), as `SPEC.md` "Integrations" says.
- **Must:** T1–T8, T14. **Stretch:** T9, T10, T12, T13, T16. **Last:** T15. **Later run:** T11 (node map, O14).

## Board

| ID | Task | Result |
| --- | --- | --- |
| T1 | Scaffold, `platform` interface, icon, reference harness, `__distill` hook | Done (13:53Z): Vitest 16, e2e 22, Electron 6, ref design 8 + app 8, lint/build/build:web clean; review 1 round PASS (7 nits for later tasks: CSP, will-redirect/permission guards, IPC sender check); ISSUES 11-17. **For Grant:** 44 px collapsed strip (ISSUES 11); full-width header vs design's sidebar header (ISSUES 13) |
| T2 | Note model: front-matter, ULID, title rules, Obsidian parse | Done (14:12Z): Vitest 306, e2e 22, Electron 6, ref design 8 + app 8, lint/build/build:web clean; byte-exact front-matter edits (byte-level splice; 3000-note fuzz in review), ULID, title/file-name rules, Obsidian parse, 50 invented fixtures incl. an Obsidian vault; review 2 rounds (collide id plain, reserved names before the first dot, invalid UTF-8 kept); ISSUES 18 (Resolved), 19. **For Grant:** Lydia's T1 no-Collide check skips `src/model/` (Planner accepted, Jolt precedent); `con.txt` → `con_.txt` (A); ISSUES 19 nit 4 (invalid YAML front-matter + first save) |
| T3 | Libraries and store, fs adapter + watcher, contract + fake server, trash, no-host mode | Not started |
| T4 | Sidebar: Recent, Pinned, LOCAL / SHARED, badges, Share / Make local | Not started |
| T5 | Live-preview editor, tabs, Source toggle, autosave, paste image | Not started |
| T6 | Links, backlinks, tags, Properties, Outline, rename updates links | Not started |
| T7 | Search: index, quick open, full-text with filters | Not started |
| T8 | Sync and conflicts: change feed, revs, cache, offline queue, conflict window | Not started |
| T14 | Settings, status bar, sync pill | Not started |
| T9 | Integrations: Jolt picker, clips, Open in Jolt, Send to Collide, Insert from Frag | Not started (stretch) |
| T10 | Distill actions (no-AI + AI through Netting core), AI notes | Not started (stretch) |
| T12 | Handwriting (Excalidraw) | Not started (stretch) |
| T13 | Web build for Hoard | Not started (stretch) |
| T16 | Audio recorder + transcription (fake) | Not started (stretch) |
| T15 | Test build (Linux only in the cloud) and handoff | Not started (last) |
| T11 | Node map | Later run (O14) |

## Next task

**T3** (`tickets/T3.md`), branch `distill/T3-store` from `distill/run`.

## Run log

- 13:34Z: `distill/run` cut from c349330 + `origin/jolt/run` (merge 8606f1d); push check passed.
- Run files written: `PLAN.md`, `PROGRESS.md`, `ISSUES.md` (1–10, (A)), `TESTER-NOTES.md`, `tickets/T1.md`–`T16.md`.
- 13:53Z: T1 squash-merged (bd10395).
- 14:12Z: T2 squash-merged (82b1c47).
