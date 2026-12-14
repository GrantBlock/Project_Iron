# Scramble — Run 1 Starting Handoff (planning, not scheduled)

Updated 2026-12-13 by the plan chat (Grant). **Nothing built yet. O1–O14 answered (Grant 2026-12-13); icon set delivered (Draft).** Home `products/scramble/` in `project_iron`; spec in `SPEC.md` (this folder). Board SC01 to SC14 Not started. Next: the prototype chat (`PROTOTYPE-BRIEF.md`), then the Planner queues it after Burst, before Rapid.

### Board (Draft, not yet approved by Grant)

Run 1 = **view, message and edit as drafts** for every Netting agent, against a Netting API contract + fake Netting server on port 3800 (SPEC "Run 1 scope vs later"). Project Iron is fixture data only. SC01–SC12 are must-haves; SC13 is stretch; SC14 always runs last.

| ID | Task | Acceptance (SPEC) | Depends on | Status |
| --- | --- | --- | --- | --- |
| SC01 | Scaffold `products/scramble/app` from the Collide shell: rename, Scramble icon (Draft set), moss `#748464` accent, Local/Shared | A1 | — | Not started |
| SC02 | Shared zod module `products/shared/agents/` (Agent, Team, Role, AgentFileRef, Presence, reconciled with Burst's Agent) + Scramble's Thread, Message, Change; fake Netting server on 3800 with a fixture registry (two example teams modelled on Project Iron on `[pc-1]`–`[pc-3]`, leaders, files, threads, open changes) | A16 | SC01 | Not started |
| SC03 | Change model in the fake server: create, diff, merge, discard, revert, out-of-date; auto-merge for agent memory commits; unit tests | A8, A10 | SC02 | Not started |
| SC04 | People list (left sidebar): team groups, leader ★ first, presence dots, status lines, Unassigned, search, Local filter; hide `iron` and `netting-job` | A2, A12 | SC02 | Not started |
| SC05 | Profile view: header, About, Skills, Experience, Files, Activity; "Not written yet" states; pictures from Jolt with initials fallback | A3 | SC04 | Not started |
| SC06 | Team page (members, computers, leader picker, add member, close team) and Role page | A4 | SC04 | Not started |
| SC07 | Team threads and direct messages (read): status, reply, report, handoff styles | A6 | SC02 | Not started |
| SC08 | Composer: team message to the leader, direct message to an agent | A7 | SC07 | Not started |
| SC09 | Live presence, messages and changes over `WS /api/live` with back-fill | A5 | SC04, SC07 | Not started |
| SC10 | Edit profile form + Open in Distill → change; Changes view with diff, Merge, Discard, Undo, "by agents" filter | A8, A10 | SC03, SC05 | Not started |
| SC11 | Roster edits as changes: add, rename, retire, move agent; create and close team; set leader | A9 | SC06, SC10 | Not started |
| SC12 | Links: Work → Burst, Session → Shatter, Open in Distill, Pick picture (Jolt), task links → Rapid (contract calls) | A11 | SC05 | Not started |
| SC13 | Directory (Cards / Table) | A2 | SC04 | Not started |
| SC14 | Handoff: this file, network check (A14), screenshot diff (A15), restart check (A13), Windows checks in `TESTER-NOTES.md` | A13–A15 | All attempted | Not started |

### For Grant

- **Done:** O1–O14 answered; icon set in `design/app-icons/Scramble/` (Draft until you mark it complete).
- **Next:** the prototype chat (`PROMPTS.md` Chat 3). It reads this SPEC and the updated `PROTOTYPE-BRIEF.md`.
- **For Burst (its own planning chat):** Burst's `Agent` moves to the shared module (`role?`/`team?`/`defaultDeviceId?` → `roleId?`/`teamId?`/`deviceId?`, `kind` gains `netting`), and Burst now also **assigns work to teams** (`docs/agent-tools.md`). Burst's approved Run 1 is view-only, so assignment is a Burst Run 2+ item to plan there.
- **For Rapid (its own planning chat):** Rapid is now **plans only** (goals, roadmaps, specs, tasks); assignment moved to Burst. Rapid's drafts still say it assigns work and need that change.
- **Not in Scramble Run 1 (Netting core work):** Forgejo on the Netting host, the registry repo and change service, auto-merge of agent memory, message delivery to leaders, presence from runs, optional GitHub mirror.

### Open decisions for Grant (O1–O14)

| # | Decision (plain language) | Options | Recommendation (Draft) |
| --- | --- | --- | --- |
| O1 | In the first version, can you change an agent's identity from Scramble, or only look? | a) look only · b) edit as drafts · c) edit and open a pull request | **b** |
| O2 | Who is on the people list? | Project Iron · plus Agent Chat · plus Netting core agents · plus Frag · plus Claude Code projects | Iron + Agent Chat in Run 1 |
| O3 | What goes on an agent's profile? | Headline, About, Skills, Experience, Files, Activity | All six |
| O4 | Messenger: what happens to Agent Chat? | a) link · b) Scramble replaces it · c) later | **a** now, **b** as the goal |
| O5 | What shows in a message thread? | Statuses and replies · run reports · handoffs · direct messages | Statuses + replies |
| O6 | When does an agent act on a message? | Next turn · wake it now · leader only | Next turn |
| O7 | Who edits personality, skills and memory? | You only · you + agents own memory · agents propose all | You; agents own memory |
| O8 | What do Local and Shared mean? | a) all Shared, Local = this PC filter · b) Local stays on the PC | **a** |
| O9 | Agent pictures | Initials now, pixel later · pixel portraits · your own images | Initials now, pixel later |
| O10 | Add, rename, retire, move agents and teams in Run 1? | Yes, as drafts · later | Yes, as drafts |
| O11 | Netting core in Run 1, and the port | Fake server; 3800 · placeholder | Fake server, 3800 |
| O12 | Icon colour and picture | Moss chevrons · moss tile · cobalt · yours | Moss, chevron squadron |
| O13 | Licence | AGPLv3 dual · proprietary | AGPLv3 dual |
| O14 | Build order | After Burst, before Rapid · before Burst · with Rapid | After Burst, before Rapid |

### Answers (Grant 2026-12-13)

| # | Answer |
| --- | --- |
| Scope | Scramble manages **all agents in Netting**: teams of several members on different computers. Project Iron is example data only; it is not managed by Scramble or Netting OS |
| Tools | **Rapid** develops the work plans; **Burst** assigns work to teams and times it; **Scramble** = who and how (`docs/agent-tools.md` updated) |
| O1 | Drafts. Netting hosts repos, changes and merges locally (Netting core scope); you merge in Scramble. GitHub can be connected; some users keep repos on GitHub only |
| O2 | Every agent in Netting (`netting`, `claude-code`, `frag` kinds); not Project Iron |
| O3 | All six sections: Headline, About, Skills, Experience, Files, Activity |
| O4 | Agent Chat stays for Lydia on Project Iron. Scramble has a message panel per team where the assigned leader posts statuses |
| O5 | All four: leader statuses + your replies, members' run reports, handoffs between teams, direct messages to one agent |
| Leader | You pick one leader per team (Team page), changeable at any time |
| O6 | Leader only: team messages go to the leader, who acts and passes work on |
| O7 | You edit every file (merge needed); agents write their own memory, merged automatically with history and Undo |
| O8 | All Shared; Local = agents on this computer (filter) |
| O9 | Your own images per agent (through Jolt) |
| O10 | Yes, as drafts: add, rename, retire, move agents; create and close teams |
| Repo engine | Forgejo on Netting (Netting core, not Scramble) |
| O11 | Fake server + contract in Run 1, port 3800 |
| O12 | Your icon set: white sine wave with spindles at peak and trough on moss `#748464` (Draft), added to `design/app-icons/Scramble/` with tokens rev 4 |
| O13 | AGPLv3 with dual licensing. Forgejo is part of Netting, not Scramble |
| O14 | After Burst, before Rapid |

### Run setup (filled when queued)

Run setup follows the queue rules (`docs/run-queue.md`): branch `scramble/run` cut from Grant's newest session branch; Planner and Coder Opus 5.5, Tester and Reviewer Sonnet; 9:00 PM – 9:00 AM Central, no new task after 8:30 AM; one sprint report per usage window on issue #2. The run creates `PLAN.md`, `PROGRESS.md` and `tickets/SC01.md`–`SC14.md` at its start. One draft pull request into `development` at the end; Grant merges.

### Grant: test on Windows 11 (after the run)

1. `cd products/scramble/app && pnpm install && pnpm electron:dev` starts Scramble with the fake server on port 3800.
2. People list shows the two example teams with ★ leaders first and presence dots. No Project Iron entries beyond the labelled example data, and no server jobs.
3. Open Hrongar's profile: all six sections; an agent with no skills file shows "Not written yet". Set his picture from Jolt.
4. Open Team A's thread: a leader status, a run report and a handoff. Send a message: it is recorded as going to the leader. Send Hrongar a direct message.
5. Edit Ysolda's skills in Distill and save: it shows in Changes with a diff, and her profile is unchanged. Merge: the profile updates. Undo: it goes back.
6. Move Farengar to Team B and make Ysolda Team B's leader: both appear as changes; merge them.
7. A fixture memory commit from Lydia shows as auto-merged with Undo.
8. Work → Burst and Session → Shatter make their recorded calls.
9. Restart: view, filters and tabs come back as left. DPI 100 % and 150 %, second monitor.
