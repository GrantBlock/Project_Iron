# Jolt — Run 1 Handoff (`jolt/run`)

Updated 2026-12-12 by the Planner (Irileth). **Board approved with the recommended defaults (Grant 2026-12-12: "use the recommended defaults"); OPEN J1–J12 answered in `SPEC.md` "Answers". Ready for the run queue** (`docs/run-queue.md`, item 3). The run creates `PLAN.md`, `PROGRESS.md`, `ISSUES.md`, `TESTER-NOTES.md` and `tickets/T1.md`–`T11.md` from `SPEC.md` at its start.

- **Start (UTC):** [filled by the run] · **Stop starting new tasks:** queue rules (`docs/run-queue.md`): agents run 9:00 PM – 9:00 AM Central, no new task after 8:30 AM, park and push at a usage limit (replaces the 4 h 15 min rule).
- **Branch:** `jolt/run`, cut from Grant's newest session branch (`origin/claude/lucid-ritchie-pz7zrd` or newer) plus `origin/frag/run`. Task branches `jolt/T<n>-<slug>` (A). One draft pull request into `development` at the end. Grant merges.
- **Task loop:** `SPEC.md` "Run brief" (Lydia tests first → Hrongar builds → Farengar reviews → Lydia tests). Models: queue rules: Planner and Coder Opus 5.5, Tester and Reviewer Sonnet.
- **Starting state:** no Jolt code. No Netting core or Agent code in the repository (OPEN J9). Run 1 builds against fakes of both.
- **Must-have:** T1, T2, T3, T5, T6, T8. Stretch: T4, T7, T9, T10.

## Board

| ID | Task | Result |
| --- | --- | --- |
| T1 | Scaffold from the Collide shell + flame icons + reference harness + `__jolt` hook | Not started |
| T2 | Fake Netting core + fake Agent (`/v1` contracts), zod schemas, status pill, unreachable state | Not started |
| T3 | Shared explorer: file operations, version conflict, live updates | Not started |
| T4 | This PC and Other devices trees + copy across (drag, Share to Netting) | Not started |
| T5 | `@netting/clip-filter` with synthetic fixtures | Not started |
| T6 | Clipboard panel: history, filters, blocked stubs, Save as file | Not started |
| T7 | Pin / unpin + Pinned section + peer pull | Not started |
| T8 | Picker + Save picker + `@netting/jolt-client` + reference test host + app registration | Not started |
| T9 | Settings: Netting address, enrolment, denylist, Local roots, clip limits | Not started |
| T10 | Test build (offline installer) | Not started |
| T11 | Handoff | Not started |

## For Grant before the run (answered 2026-12-12; kept for the record)

- **Answer:** OPEN J1–J12 in `SPEC.md`. J3, J9, J10 and J11 change the board itself.
- **Conflict to settle (J11):** Shatter Run 1's T5 (`shatter/T5-clipboard`, Lydia's tests committed 2026-12-11) builds Shatter's own clip capture, filter and port-3600 store. Jolt now owns that.
- **Icons:** Grant supplies the flame set (white on `#E25822`, black on transparent, speckle pixel art radiating from the bottom edge) in `products/jolt/design/icons/`, or approves T1 drawing it from the brief.
- **Scheduled task:** none yet. Create it after the board is approved.

## Next step

Grant answers OPEN J1–J12. The Planner then updates `SPEC.md`, records each decision as a dated line in `docs/agentic-dev-plan.md`, and writes `tickets/T1.md` to `T11.md` and `PROGRESS.md`.
