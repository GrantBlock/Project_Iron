# Scramble — Run 1 Starting Handoff (planning, not scheduled)

Updated 2026-12-13 by the process chat (Grant). **Nothing built yet.** Home `products/scramble/` in `project_iron`; spec in `SPEC.md` (this folder). Board SC01 to SC14 Not started. Waiting on Grant: O1–O14, then the icon chat and the prototype chat.

### Board (Draft, not yet approved by Grant)

Run 1 = **view + draft edits** of identity and team roles against a Netting API contract + fake Netting server (SPEC "Run 1 scope vs later"). Workload, usage and the queue are Rapid's (`docs/agent-tools.md`). SC01–SC10 are must-haves; SC11–SC13 are stretch; SC14 always runs last.

| ID | Task | Acceptance (SPEC) | Depends on | Status |
| --- | --- | --- | --- | --- |
| SC01 | Scaffold `products/scramble/app` from the Collide shell: rename, Scramble icon (draft), accent, Local/Shared | A1 | — | Not started |
| SC02 | API contract: zod types for Agent, Team, Role, AgentFileRef, Presence, Thread, Message, AgentDraft (Agent/Team/Role shared with Rapid and Burst); fake Netting server with a fixture `teams.md`, role files, threads | A13 | SC01 | Not started |
| SC03 | Parser for `agents/teams.md` and role files, unit-tested against copies of today's files | A3 | SC02 | Not started |
| SC04 | People list (left sidebar): team groups, presence dots, status lines, search | A2, A9 | SC02 | Not started |
| SC05 | Profile view: header, About, Skills, Experience, Files, Activity | A3 | SC04 | Not started |
| SC06 | Team and Role pages | A4 | SC04 | Not started |
| SC07 | Messages: per-agent and per-team threads in the right sidebar (read) | A6 | SC02 | Not started |
| SC08 | Live presence and messages over `WS /api/live` with back-fill | A5 | SC04, SC07 | Not started |
| SC09 | Edit profile form + Open in Distill → drafts with diff; Drafts view | A7 | SC05 | Not started |
| SC10 | Links: Workload → Rapid, Schedule → Burst, Session → Shatter (contract calls) | A8 | SC05 | Not started |
| SC11 | Directory (Cards / Table) | A2 | SC04 | Not started |
| SC12 | `chat`, `netting` and `frag` kinds (only if O2 includes them) | A2 | SC04 | Not started |
| SC13 | Agent Chat link or fold-in (per O4) | — | SC07 | Not started |
| SC14 | Handoff: this file, network check (A11), screenshot diff (A12), Windows checks in `TESTER-NOTES.md` | A11, A12 | All attempted | Not started |

### For Grant

- **Answer O1–O14** (below). The plan chat updates SPEC.md, the Planner turns the answers into dated lines in `docs/agentic-dev-plan.md` and cuts `tickets/SC01.md` onward.
- **Provide:** the icon set (icon chat, `ICON-BRIEF.md`) and the prototype (prototype chat, `PROTOTYPE-BRIEF.md`).
- **Not in Scramble Run 1 (Netting core work):** the real repo poller (shared with Burst and Rapid), the agent registry, sending messages.

### Open decisions for Grant (O1–O14)

| # | Decision (plain language) | Options | Recommendation (Draft) |
| --- | --- | --- | --- |
| O1 | In the first version, can you change an agent's identity from Scramble, or only look? | a) look only · b) edit as drafts that you copy into the repo yourself · c) edit and have Scramble open a pull request | **b** |
| O2 | Who is on the people list? | Project Iron only · plus Lydia in Agent Chat · plus Netting core agents (voice) · plus Frag characters · plus Claude Code projects | Iron + Agent Chat in Run 1 |
| O3 | What goes on an agent's profile? | Headline, About (personality), Skills, Experience, Files, Activity: add or drop any | All six |
| O4 | Messenger: what happens to Agent Chat? | a) stays its own app; Scramble links to it · b) Scramble's Messages becomes the chat (Agent Chat retires) · c) decide later | **a** for Run 1, **b** as the goal |
| O5 | What shows in an agent's message thread? | a) its reports and issue #2 comments · b) plus its pull request reviews · c) plus Claude Code session summaries | **a + b** |
| O6 | Can you message an agent and have it act on it? Cloud agents can't hear Netting directly | a) not in Run 1 · b) post as an issue #2 comment the agent reads next run · c) only Netting-hosted agents | **a** now, **b** next |
| O7 | Who edits personality, skills and memory? | a) you in Distill · b) also the Planner, as drafts you approve · c) agents edit their own memory, like Lydia | **a** now, **c** later for memory only |
| O8 | What do Local and Shared mean here? | a) everything Shared; Local = "agents on this PC" filter · b) Local agents' files stay on that PC until shared | **a** (same as Burst) |
| O9 | Agent pictures | a) speckle pixel portraits like the app icons · b) initials on a colour · c) you supply images | **b** in Run 1, **a** later |
| O10 | Can you add, rename, retire or move an agent between teams from Scramble? | a) later, through a pull request · b) Run 1 | **a** |
| O11 | Netting core in Run 1: real or fake? And the port | Fake server + contract; port `[scramble-port]` | Fake server; port set by you |
| O12 | Icon color and picture (`ICON-BRIEF.md` I1, I2) | Moss `#748464` · cobalt `#345CC4` · signal red `#CC0414` · your reference; chevron squadron or lifted tile | **Moss**, chevron squadron |
| O13 | License | AGPLv3 dual (like Collide, Jolt, Frag) · proprietary (like Shatter) | AGPLv3 dual |
| O14 | Build order with Rapid | Scramble first (Rapid reads its Agent and Team data) · Rapid first · together | **Scramble, then Rapid**, both at the end of the queue after Burst |

### Answers (Grant, date)

| # | Answer |
| --- | --- |
| O1–O14 | |

### Run setup (filled when queued)

Run setup follows the queue rules (`docs/run-queue.md`): branch `scramble/run` cut from Grant's newest session branch; Planner and Coder Opus 5.5, Tester and Reviewer Sonnet; 9:00 PM – 9:00 AM Central, no new task after 8:30 AM; one sprint report per usage window on issue #2. The run creates `PLAN.md`, `PROGRESS.md` and `tickets/SC01.md`–`SC14.md` at its start. One draft pull request into `development` at the end; Grant merges.

### Grant: test on Windows 11 (after the run)

1. `cd products/scramble/app && pnpm install && pnpm electron:dev` starts Scramble with the fixtures.
2. People list shows Team A, Team B and Irileth with presence dots; Hrongar shows "Working on T7".
3. Open Hrongar's profile: headline, role, team, branch prefix and files match `agents/teams.md`; his thread shows in the right sidebar.
4. Edit Lydia's memory file in Distill, save: it appears in Drafts with a diff, and nothing changed in the repo.
5. Workload opens Rapid's link, Schedule opens Burst's (recorded calls with the fakes).
6. Restart: view, filters and tabs come back as left. DPI 100 % and 150 %, second monitor.
