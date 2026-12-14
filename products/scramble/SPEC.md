# Scramble — Feature Spec

2026-12-13 · Grant (plan chat). **Status: planning draft v3, O1–O14 answered.** Decided items are marked *(Grant 2026-12-13)*. Everything else is a recommendation, marked `Draft (not yet approved by Grant):` or (A) for an assumption. The answers are in `HANDOFF.md` → Answers. Tickets are cut by the run.

v3 (plan chat): Scramble manages **every agent in Netting**, not Project Iron. Project Iron is only the example data. Changes are drafts on a **Netting-hosted repo (Forgejo on Netting core)** that Grant merges in Scramble. Each team has a **leader** who posts statuses in the team thread. The agent tool split is now Rapid = plans, Burst = assigns work to teams and times it, Scramble = who and how (`docs/agent-tools.md`).

## Goal

Scramble manages the **agents in Netting: who they are, which team they are on, who leads each team, and how they talk** *(Grant 2026-12-13)*. It is modelled on a **friends list, a messenger and a LinkedIn profile** (Slack, Teams, LinkedIn) *(Grant 2026-12-13)*. Every agent is a person on a team, with a profile, a presence dot and messages. Teams of several agents run on different computers *(Grant 2026-12-13)*. Like every Netting app it is self-owned, and its data lives only on the user's own Netting server.

**Not in Scramble:** Project Iron (Irileth, Lydia, Hrongar, Farengar, Belethor, Ysolda, Carlotta). Iron is the team building the platform. Scramble and Netting OS do not manage it, and Lydia stays in Agent Chat *(Grant 2026-12-13)*. Iron's two-team structure is used only as **example fixture data**.

| Scramble edits | Scramble reads (owned elsewhere) |
| --- | --- |
| Agents: name, picture, headline, role, team, personality, skills, memory, prompt, model, device. Teams: name, members, **leader**. Roles. Messages | Work plans, goals, specs (**Rapid**); which team gets which work and when, runs (**Burst**) |

**What Scramble shows**

| Item | Modelled on | Example (fixture) |
| --- | --- | --- |
| People list | Slack/Teams sidebar, friends list | Team A: ★ Lydia ●, Hrongar ●, Farengar ○; Team B … |
| Presence | Slack status dot + status line | ● Working on B04 · ⏸ Parked · ○ Idle · ⛔ Blocked · ⚫ Offline |
| Profile | LinkedIn profile | Picture, name, headline ("Coder · Team A · [pc-2]"), About, Skills, Experience, Files, Activity |
| Team page | Teams team / LinkedIn company page | Members, **leader ★**, computers, the team's role mix |
| Role page | Job description | Coder: role file, held by Hrongar and Ysolda |
| Team thread | Slack channel | Leader's status posts, Grant's replies, members' run reports, handoffs between teams |
| Direct messages | Messenger | Grant ↔ one agent |
| Changes | Pull requests | Every pending edit with a diff; Merge, Discard, Undo |

**Success criteria**

- Every agent's profile, presence and latest message open in one click from the people list, in under 2 seconds on the tailnet
- A presence change or new message shows within 5 seconds
- Every identity and roster change is a form or an editor that produces a **change with a diff**, never a hand-edited file. Nothing takes effect until Grant merges it, except an agent's own memory (see Changes)
- Nothing leaves the Netting server, except the calls the agents themselves make and an optional GitHub mirror the user connects

## Run 1 scope vs later

*(O1, O10 Grant 2026-12-13)* **Run 1 = view, message and edit as drafts, against a Netting API contract and a fake Netting server.**

| | Run 1 | Run 2+ |
| --- | --- | --- |
| People, teams, roles | Read from the Netting registry (fake server) | — |
| Profile and file edits | Drafts (changes) with a diff; Merge, Discard, Undo in Scramble | — |
| Roster | Add, rename, retire, move agents between teams; create and close teams; set the leader, all as drafts *(O10)* | — |
| Agent memory | Agents write their own memory; merged automatically, with history and Undo *(O7)* | — |
| Presence | Live from Netting core (fake in Run 1) | Custom status set by Grant ("on hold until Monday") |
| Messages | Read and send: team threads and direct messages *(O5)*; delivered to the team leader *(O6)* | Group threads across teams |
| Repo engine | Contract only; the fake server simulates branches and merges | Forgejo on Netting core (Netting core run) |
| GitHub | — | Optional mirror the user connects (some users keep repos on GitHub only) |

## People (which agents)

*(O2 Grant 2026-12-13)* Every agent in Netting. The shared `Agent.kind`:

| Kind | Who | In Scramble's people list |
| --- | --- | --- |
| `netting` | Netting agents in teams, running on Netting or the user's PCs | Yes: the main case |
| `claude-code` | Claude Code agents on the PCs that the user registers in Netting | Yes |
| `frag` | Frag characters (Thud, Batter, Quiver, plain Frag) | Yes, as a "Frag" group (A) |
| `netting-job` | Server jobs (backups, sync): Burst's kind | No: services, not people |
| `iron` | Project Iron (Burst shows its runs) | No *(Grant 2026-12-13)* |

## Teams and leaders

- A team has members on one or more computers *(Grant 2026-12-13)*.
- **Grant picks one leader per team** on the Team page and can change it at any time *(Grant 2026-12-13)*. The leader is marked ★ in the people list and on the Team page.
- The leader **posts statuses** in the team thread *(Grant 2026-12-13)*.
- Messages to a team go **to the leader only**. The leader reads them, acts, and passes work on to members *(O6 Grant 2026-12-13)*. The leader reads new messages at the start of its next turn (A).
- An agent belongs to at most one team (A). Agents with no team are listed under "Unassigned".

## Changes (drafts, merges, undo)

*(O1, O7, O10 Grant 2026-12-13)* Agent identity lives in a **registry repo on Netting**. Netting core hosts repos, changes and merges locally with **Forgejo on Netting** *(Grant 2026-12-13)*. GitHub can be connected as an optional mirror (A: Forgejo push mirror). This is **Netting core scope, not Scramble's**. Scramble only talks to the Netting core API, never to Forgejo directly (A).

`Draft (not yet approved by Grant):` registry layout, one folder per agent:

```
registry/
  teams.yaml                    # teams, members, leader
  roles/<role>.md               # job descriptions
  agents/<id>/profile.yaml      # name, headline, role, team, model, device, picture (Jolt ref)
  agents/<id>/personality.md
  agents/<id>/skills.md
  agents/<id>/memory.md
  agents/<id>/prompt.md
```

| Who | What | How it lands |
| --- | --- | --- |
| Grant | Any field, any file, any roster change | A change (branch) with a diff. **Merge** in Scramble applies it; **Discard** drops it; **Undo** reverts a merged change |
| An agent | Its own `memory.md` only | Committed and **merged automatically**, listed in the agent's history with Undo |
| An agent | Anything else (personality, skills, prompt) | Not allowed in Run 1 |

Two open changes that touch the same file: the second shows "out of date" and must be rebased (Netting core does it) before Merge (A).

## Data model

Netting core owns this data. Zod schemas live in a **shared module** `products/shared/agents/` (A), imported by Scramble, Rapid, Burst and Hoard. Scramble writes `Agent`, `Team` and `Role`; the others only read them.

```ts
Agent     { id, name, kind: "netting"|"claude-code"|"frag"|"netting-job"|"iron",
            picture?: JoltRef,                      // O9: user's own image via Jolt; initials when none (A)
            headline, roleId?, teamId?, model?, deviceId?,
            colour,                                  // Burst's agent colour
            scope: "local"|"shared",                 // O8: always "shared"; Local is a filter
            source: { type, ref },                   // Burst: where its runs come from
            enabled, retired,
            files: AgentFileRef[], presence: Presence }
Role      { id, name, file: AgentFileRef }
Team      { id, name, leaderId, members: AgentId[], deviceIds: DeviceId[], description? }
AgentFileRef { id, agentId?, kind: "role"|"personality"|"skills"|"memory"|"prompt"|"other",
            path, rev, updatedAt }
Presence  { state: "working"|"idle"|"parked"|"blocked"|"offline", line?, runId?, taskId?, since }
Thread    { id, kind: "team"|"direct", subjectId }        // team id, or agent id
Message   { id, threadId, from: AgentId | "user",
            kind: "status"|"reply"|"report"|"handoff"|"direct",
            body, runId?, handoff?: { fromTeamId, toTeamId, taskRef? }, at }
Change    { id, kind: "field"|"file"|"roster", targets: string[], branch, baseRev,
            diff, author: "user" | AgentId,
            state: "open"|"out-of-date"|"merged"|"auto-merged"|"discarded"|"reverted",
            createdAt, mergedAt? }
```

**Reconciled with Burst** (`products/burst/SPEC.md`): Burst's `Agent { role?, team?, defaultDeviceId? }` become `roleId?`, `teamId?`, `deviceId?`. Burst's `colour`, `scope`, `source` and `enabled` are kept as they are. Burst's `kind` list gains `netting`. `Device` stays Burst's. `taskId` is a reference only: tasks belong to Rapid, assignments and runs to Burst.

## UI

Collide shell: top tab bar, full-height left sidebar with Scramble at its top, canvas, right sidebar, status bar. Inside Netting OS it sits above the lower taskbar. The left sidebar is a **people list** like Slack/Teams.

```
┌────────────────────────────────────────────────────────────────────────────┐
│ Tabs: Hrongar · Team A · Changes (2) · +                         🔍 Search  │
├───────────────┬────────────────────────────────────────┬───────────────────┤
│ SCRAMBLE      │  ┌──────┐  Hrongar                    │ # Team A          │
│ Local|Shared  │  │ pic  │  Coder · Team A · [pc-2]    │ ★ Lydia · status  │
│               │  └──────┘  ● Working on B04            │  "B04 tests pass, │
│ ▾ Team A      │  [Edit profile] [Message] [Work→Burst] │   B05 next"       │
│   ★● Lydia    │  About                                 │ Hrongar · report  │
│   ● Hrongar   │   Writes code to pass the tests …      │ ↪ Handoff to B    │
│   ○ Farengar  │  Skills  TypeScript · Electron · …     │ You · reply       │
│ ▾ Team B      │  Experience  B01–B04 · Jolt T3         │ ───────────────── │
│   ★⏸ Belethor │  Files  personality · skills · memory  │ [ Message Lydia… ]│
│   ○ Ysolda    │  Activity  run report 12-13 …          │  (to the leader)  │
│ ▾ Unassigned  │                                        │                   │
│ Roles·Changes │                                        │                   │
│ Directory     │                                        │                   │
└───────────────┴────────────────────────────────────────┴───────────────────┘
```

**Views**

- **Profile** (default when a person is picked) *(O3: all six sections)*: header (picture, name, headline, presence, buttons), About (personality), Skills, Experience (work done, read from Burst's runs and Rapid's tasks), Files, Activity (its reports and statuses). An empty section shows "Not written yet" with Edit (A).
- **Team**: members with presence, **leader picker**, computers, role mix, Add member, Close team.
- **Role**: the job description and who holds it; a change shows who it affects.
- **Team thread** (right sidebar or full tab): status, reply, report and handoff messages in time order, each with its own style. The composer sends to the leader.
- **Direct messages**: one thread per agent.
- **Edit profile**: a form for the fields, Distill for the files; Save creates a change.
- **Changes**: open, merged and auto-merged changes with a diff; Merge, Discard, Undo. Filter: by agent, by team, "by agents" (memory).
- **Directory** (Cards / Table): everyone at once, like a friends-list grid; add agent here.

**Right sidebar**: the open person's team thread or direct messages (Slack-style), or the open change.

## Local and Shared

*(O8 Grant 2026-12-13)* Every agent and change is stored on Netting (**Shared**). **Local** is a filter: the agents that run on this computer.

## Agent Chat

*(O4 Grant 2026-12-13)* Agent Chat stays as it is, for Lydia on Project Iron. Scramble does not link to it or replace it. Scramble's messages are for the Netting teams.

## Integrations

| App | How | Run |
| --- | --- | --- |
| Burst | **Work → Burst** opens the agent's or team's lane (assignments and runs); Experience and presence read Burst's runs; handoff messages link to the Burst assignment | 1 (links + read) |
| Rapid | Experience reads Rapid's tasks; a task in a status message links to Rapid | 1 (links + read) |
| Distill | Personality, skills, memory and role files open in Distill; saving creates a change | 1 |
| Jolt | Agent pictures are the user's own images, picked through Jolt *(O9)* | 1 |
| Shatter | Open the agent's live session | 1 (link) |
| Hoard | Read-only people list and team threads (contract test only) | Later |
| Netting core | Registry, changes and merges (Forgejo), message delivery, presence | 1 (fake) / Netting core run (real) |

## Netting core APIs it needs

Served by Netting core on the tailnet over HTTPS with the private CA; path prefix `/api`; auth with the Netting device token like the other apps (A). **Run 1 builds against this contract and a fake Netting server on port 3800** *(O11 Grant 2026-12-13)*. In public docs the real port stays `[scramble-port]`.

| Endpoint (Draft) | Purpose |
| --- | --- |
| `GET /api/agents`, `GET /api/agents/:id` | People and profiles (shared with Burst, Rapid, Hoard) |
| `GET /api/teams`, `GET /api/roles` | Teams (with leader) and roles |
| `GET /api/agent-files/:id?rev=` | File body at a revision |
| `GET /api/threads?kind&subject`, `GET /api/threads/:id/messages?since=` | Team threads and direct messages |
| `POST /api/threads/:id/messages` | Send; Netting core delivers team messages to the leader |
| `GET /api/changes?state&agent&team`, `GET /api/changes/:id` | Changes with diff |
| `POST /api/changes` | Create a change (field, file or roster edit) |
| `POST /api/changes/:id/merge`, `/discard`, `/revert` | Merge, discard, undo |
| `WS /api/live` topics `presence`, `messages`, `changes` | Live (same socket as Burst) |

**Netting core work (not the Scramble app):** Forgejo on the Netting host; the registry repo; the change/merge service over Forgejo; auto-merge of agent memory; message delivery to leaders; presence from agent runs; optional GitHub mirror.

## Tech stack

Same stack, shell and build as Collide *(Grant 2026-12-13)*: no new framework.

| Layer | Choice | Role |
| --- | --- | --- |
| App shell | Electron + React/TypeScript, the Collide shell (not Next.js) | Window, tabs, sidebars, settings, Local/Shared |
| Markdown | Collide's renderer (A) | Profile sections, message bodies |
| Diff | `diff` (BSD) (A) | Changes view, fake server |
| YAML | `yaml` (ISC) (A) | `profile.yaml`, `teams.yaml` in the fake server |
| Validation | zod | Contract shared with the fake server, Burst, Rapid, Hoard |
| Live | WebSocket | Presence, messages, changes |
| Tests | Vitest, Playwright, Electron e2e (as Collide) | |
| Licence | AGPLv3 with dual licensing *(O13 Grant 2026-12-13)*. Forgejo runs as part of Netting, not Scramble, so it does not affect Scramble's licence | Every dependency must be AGPL-compatible |

## Design system

Collide `design-system/` unchanged, with Scramble's accent.

- **Icon** *(O12 Grant 2026-12-13)*: one white speckle sine wave (one full period, edge to edge on the centerline) with Burst-length spindles at the peak and trough, on **moss**; plus black-on-transparent. In `design/app-icons/Scramble/` (`white-on-moss/`, `black-on-transparent/`, `scramble_gen.py`), desktop icon `products/netting/desktop/icons/scramble.svg`. Status Draft until Grant marks it complete. Coloured outside the app; `currentColor` inside.
- **Accent**: Aura moss `#748464` *(Grant 2026-12-13, icon set; tokens rev 4)*. Closest ground to Shatter olive (ΔE 8.2); no small body text on moss.
- **Presence colours** (A): working = accent; idle = outline ink; parked = striped; blocked = signal red-orange; offline = graphite. Leader ★ uses the text colour.
- **Message styles** (A): status = accent rule on the left; report = card with status chip (as Agent Chat reports); handoff = ↪ row naming both teams; reply and direct = plain bubbles.
- **Pictures** *(O9)*: the user's own image per agent through Jolt; initials on the agent colour until one is set (A).
- **Prototype**: `products/netting/desktop/apps/scramble/` is the build reference.

## Storage

The app stores only view settings (`settings.json`). Agents, teams, roles, files and changes live in the Netting registry repo; messages and presence in Netting core; pictures in Jolt.

## Security

- No Claude, GitHub or Forgejo credentials are shown or stored by Scramble. Accounts and the GitHub mirror appear by name only.
- Nothing takes effect without Grant's Merge, except an agent's own memory (auto-merged, with Undo).
- Memory files stay on Netting and are never sent to a cloud AI by Scramble. If a GitHub mirror is connected, `memory.md` is left out of it by default (A).

## Acceptance criteria

Run 1 is Done when every row passes on the run branch against the fake Netting server (port 3800), and the Windows rows pass on Grant's PC.

| # | Criterion | Check |
| --- | --- | --- |
| A1 | App starts from the Collide shell as Scramble (name, icon, moss accent), with Local/Shared | Electron e2e |
| A2 | People list groups the fixture agents by team, leader first with ★, presence dots and status lines; `iron` and `netting-job` agents are not listed | Playwright |
| A3 | Profile shows header, About, Skills, Experience, Files and Activity from the fixture registry; empty sections show "Not written yet" | Playwright |
| A4 | Team page lists members and computers and changes the leader (as a change); Role page lists holders | Playwright |
| A5 | A presence, message or change event on the fake server shows in ≤ 5 s with no refresh | e2e with WS |
| A6 | Team thread shows status, reply, report and handoff messages in time order with their styles; direct messages per agent | Playwright |
| A7 | Sending in a team thread posts to the leader (recorded call); sending a direct message posts to that agent | e2e (calls recorded) |
| A8 | Profile and file edits create a change with a correct diff; nothing takes effect before Merge; Merge, Discard and Undo update the profile | e2e against the fake server |
| A9 | Roster changes (add, rename, retire, move, create and close team) work as changes, as in A8 | e2e |
| A10 | An agent memory commit on the fake server shows as auto-merged with Undo | e2e |
| A11 | Work → Burst, Open in Distill, Session → Shatter and Pick picture (Jolt) make the right contract calls | e2e (calls recorded) |
| A12 | Search finds a person by name, role, team or skill; the Local filter shows only this computer's agents | Playwright |
| A13 | Filters and open tabs survive a restart | Electron e2e |
| A14 | No network call leaves the tailnet / fake server host | e2e network log |
| A15 | Design-system tokens only; screenshots match the prototype within 2 % | Reviewer + `pnpm ref` |
| A16 | Burst, Rapid and Hoard read `GET /api/agents` and `GET /api/teams` from the shared module | Contract test |

## Build phases

| Phase | Deliverable | Done when |
| --- | --- | --- |
| 1. Scramble Run 1 | People, profiles, teams + leaders, roles, threads (read + send), changes, roster edits, presence, against the fake server | A1–A16 |
| 2. Real Netting core | Forgejo, registry repo, change service, message delivery, presence (Netting core run) | The same specs pass against Netting core |
| 3. GitHub mirror | Optional push mirror per repo | Per Netting core plan |
| 4. Mobile | Hoard people list and team threads | Hoard's run |

**Out of scope (Run 1):** Project Iron and Agent Chat; work plans (Rapid); assignment and timing (Burst); the real Forgejo and GitHub; custom status; threads across teams; agent-proposed changes to anything but memory.

## Open questions

None left from O1–O14 (see `HANDOFF.md` → Answers). New questions from the prototype come as P1….
