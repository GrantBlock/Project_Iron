# Rapid — Run 1 Starting Handoff (planning, not scheduled)

Updated 2026-12-13 by the process chat (Grant). **Nothing built yet.** Home `products/rapid/` in `project_iron`; spec in `SPEC.md` (this folder). Board RA01 to RA14 Not started. Waiting on Grant: O1–O14, then the icon chat and the prototype chat.

### Board (Draft, not yet approved by Grant)

Run 1 = **view + draft plans** against a Netting API contract + fake Netting server (SPEC "Run 1 scope vs later"). RA01–RA10 are must-haves; RA11–RA13 are stretch; RA14 always runs last.

| ID | Task | Acceptance (SPEC) | Depends on | Status |
| --- | --- | --- | --- | --- |
| RA01 | Scaffold `products/rapid/app` from the Collide shell: rename, Rapid icon (draft), accent, Local/Shared | A1 | — | Not started |
| RA02 | API contract: zod types for Goal, RoadmapItem, SpecRef, Task, Assignment, Capacity, Lane, Clash, PlanDraft (Agent/Team from Scramble, Run from Burst); fake server with fixtures | A13 | RA01 | Not started |
| RA03 | Markdown-table parsers for `app-roadmap.md`, `run-queue.md`, SPEC acceptance/open rows, HANDOFF boards; unit-tested on copies of today's files | A2 | RA02 | Not started |
| RA04 | Tasks board (status / assignee / team) + right-sidebar task detail | A6 | RA03 | Not started |
| RA05 | Goals with rolled-up progress | A3 | RA04 | Not started |
| RA06 | Roadmap timeline with dependency arrows | A4 | RA03 | Not started |
| RA07 | Specs coverage grid (tasks × acceptance rows, open questions) | A5 | RA03 | Not started |
| RA08 | Capacity view and its update on a move | A8 | RA04 | Not started |
| RA09 | Draft plan: moves by drag and drop, diff, Send to Irileth (Planner prompt + file diffs) | A9 | RA04, RA08 | Not started |
| RA10 | Links: Assignee → Scramble, Slot → Burst, Open in Distill (contract calls) | A10 | RA04 | Not started |
| RA11 | Venn: file clashes, shared accounts, goals by task | A7 | RA03 | Not started |
| RA12 | Live task status and capacity over `WS /api/live` | — | RA02, RA04 | Not started |
| RA13 | Actual vs estimate from Burst runs on each task | — | RA04 | Not started |
| RA14 | Handoff: this file, network check (A11), screenshot diff (A12), Windows checks in `TESTER-NOTES.md` | A11, A12 | All attempted | Not started |

### For Grant

- **Answer O1–O14** (below). The plan chat updates SPEC.md, the Planner turns the answers into dated lines in `docs/agentic-dev-plan.md` and cuts `tickets/RA01.md` onward.
- **Provide:** the icon set (icon chat) and the prototype (prototype chat).
- **Not in Rapid Run 1 (Netting core work):** the real repo poller, live usage, applying plans.

### Open decisions for Grant (O1–O14)

| # | Decision (plain language) | Options | Recommendation (Draft) |
| --- | --- | --- | --- |
| O1 | In the first version, can you change the plan in Rapid, or only look? | a) look only · b) rearrange as a draft that Irileth applies · c) Rapid edits the repo files through a pull request | **b** |
| O2 | Which of the six views are must-haves for Run 1? | Goals · Roadmap · Specs · Tasks · Venn · Capacity | Tasks, Roadmap, Specs, Capacity, Goals; Venn stretch |
| O3 | What are the "large goals"? | a) one per app (Phase 1 done) · b) your own goals above the apps (e.g. "Netting OS usable daily") · c) both | **c** |
| O4 | Where do new goals live until Rapid can write the repo? | a) a new `docs/goals.md` · b) Netting core only · c) in `app-roadmap.md` | **a** |
| O5 | What does a Venn diagram compare? | Tasks by the files they change (lane clashes) · agents by shared account · goals by shared tasks · your own sets | First two in Run 1 |
| O6 | Where does capacity come from? Claude doesn't publish a live usage number to apps | a) the Rate-by-plan estimates · b) usage written in reports · c) both, marked estimate vs reported | **c** |
| O7 | Task estimates | a) Planner's estimates in tickets · b) average of Burst's actual runs per task type · c) you type them | **a**, with **b** shown beside it |
| O8 | What do Local and Shared mean here? | a) all Shared; Local = "this PC's runs" filter · b) other | **a** |
| O9 | Should Rapid suggest allocations with AI (through Netting core)? | a) not in Run 1 · b) a "suggest" button | **a** |
| O10 | Build the timeline, board and Venn ourselves, or use a library? | a) own components (no new licence issues) · b) an open-source chart library the Planner approves | **a** |
| O11 | Netting core in Run 1: real or fake? And the port | Fake server + contract; port `[rapid-port]` | Fake server; port set by you |
| O12 | Icon color and picture (`ICON-BRIEF.md` I1, I2) | Cobalt `#345CC4` · graphite `#646C6C` · signal red `#CC0414` · your reference; Venn or roadmap bars | **Cobalt**, Venn |
| O13 | License | AGPLv3 dual · proprietary (it may sell as a product, like Shatter) | Your call: AGPLv3 dual by default |
| O14 | Build order | After Scramble (Rapid reads its agents and teams), both at the end of the queue | **After Scramble** |

### Answers (Grant, date)

| # | Answer |
| --- | --- |
| O1–O14 | |

### Run setup (filled when queued)

Run setup follows the queue rules (`docs/run-queue.md`): branch `rapid/run` cut from Grant's newest session branch; Planner and Coder Opus 5.5, Tester and Reviewer Sonnet; 9:00 PM – 9:00 AM Central, no new task after 8:30 AM; one sprint report per usage window on issue #2. The run creates `PLAN.md`, `PROGRESS.md` and `tickets/RA01.md`–`RA14.md` at its start. One draft pull request into `development` at the end; Grant merges.

### Grant: test on Windows 11 (after the run)

1. `cd products/rapid/app && pnpm install && pnpm electron:dev` starts Rapid with the fixtures.
2. Roadmap shows the fixture queue in order with arrows; Tasks board groups by assignee.
3. Specs: the fixture SPEC shows one uncovered acceptance row and one unanswered O-question.
4. Drag a task from Team A to Team B: Capacity changes, the draft plan counts one edit, the clash flag clears or appears.
5. Send to Irileth: a Planner prompt and file diffs appear; nothing changed in the repo.
6. Restart: views and tabs come back as left. DPI 100 % and 150 %, second monitor.
