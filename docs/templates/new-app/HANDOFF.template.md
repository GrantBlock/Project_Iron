# {{App}} — Run 1 Starting Handoff (planning, not scheduled)

Updated {{date}} by the plan chat (Grant). **Nothing built yet.** Home `products/{{app}}/` in `project_iron`; spec in `SPEC.md` (this folder). Board {{PFX}}01 to {{PFX}}nn Not started. Waiting on Grant: O1–On.

### Board (Draft, not yet approved by Grant)

Run 1 = {{one line}} against a Netting API contract + fake Netting server (SPEC "Run 1 scope vs later"). {{PFX}}01–{{PFX}}xx are must-haves; the rest are stretch; the last task always runs last.

| ID | Task | Acceptance (SPEC) | Depends on | Status |
| --- | --- | --- | --- | --- |
| {{PFX}}01 | Scaffold `products/{{app}}/app` from the Collide shell: rename, {{App}} icon (draft), {{accent}} accent, Local/Shared | A1 | — | Not started |
| {{PFX}}02 | API contract: zod types for {{entities}}; fake Netting server with fixtures | An | {{PFX}}01 | Not started |
| … | | | | |
| {{PFX}}nn | Handoff: this file, perf check, network check, screenshot diff, Windows checks in `TESTER-NOTES.md` | | All attempted | Not started |

### For Grant

- **Answer O1–On** (below). The Planner turns the answers into dated lines in `docs/agentic-dev-plan.md` and cuts `tickets/{{PFX}}01.md` onward.
- **Provide:** the icon set (icon chat) and the prototype (prototype chat).
- **Not in {{App}} Run 1 (Netting core work):** {{…}}

### Open decisions for Grant (O1–On)

| # | Decision | Options | Recommendation (Draft) |
| --- | --- | --- | --- |
| O1 | | a) · b) · c) | |

### Answers (Grant, date)

| # | Answer |
| --- | --- |
| O1 | |

### Run setup (filled when queued)

Run setup follows the queue rules (`docs/run-queue.md`): branch `{{app}}/run` cut from Grant's newest session branch; Planner and Coder Opus 5.5, Tester and Reviewer Sonnet; 9:00 PM – 9:00 AM Central, no new task after 8:30 AM; one sprint report per usage window on issue #2. The run creates `PLAN.md`, `PROGRESS.md` and `tickets/{{PFX}}01.md`… at its start. One draft pull request into `development` at the end; Grant merges.

### Grant: test on Windows 11 (after the run)

1. `cd products/{{app}}/app && pnpm install && pnpm electron:dev` starts {{App}} with the fixtures.
2. {{…}}
3. Restart: view, filters and tabs come back as left.
4. DPI 100 % and 150 %, second monitor.
