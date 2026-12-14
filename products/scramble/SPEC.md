# Scramble — Feature Spec

2026-12-13 · Grant (process chat). **Status: planning draft v2 (starting draft for the plan chat).** Decided items are marked *(Grant 2026-12-13)*. Everything else is a recommendation, marked `Draft (not yet approved by Grant):` or (A) for an assumption. Questions only Grant can answer are numbered **O1–O14** in `HANDOFF.md`. Tickets are not cut until they are answered.

v2: workload, usage and the run queue moved to **Rapid**. Scramble is identity and team roles only (`docs/agent-tools.md`).

## Goal

Scramble edits the agents' **identity and team roles** *(Grant 2026-12-13)*. It is modelled on a **friends list, a messenger and a LinkedIn profile** (Slack, Teams, LinkedIn) *(Grant 2026-12-13)*. Every agent is a person on a team with a profile, a presence dot and a message thread. Like every Netting app it is self-owned, and its data lives only on the user's own Netting server.

| Scramble edits | Scramble reads (owned elsewhere) |
| --- | --- |
| Name, avatar, headline, role, team, personality, skills, memory, scheduled-task prompt, branch prefix, label, which team it reviews | Workload, assignments and account usage (**Rapid**); schedule and run history (**Burst**) |

**What Scramble shows**

| Item | Modelled on | Example |
| --- | --- | --- |
| People list | Slack/Teams sidebar, friends list | Team A: Lydia ●, Hrongar ●, Farengar ○; Team B …; Irileth |
| Presence | Slack status dot + status line | ● Working on T7 · ⏸ Parked at cap · ○ Idle · ⚫ Offline |
| Profile | LinkedIn profile | Avatar, name, headline ("Coder · Team A"), About (personality), Skills, Experience (runs and tasks done), Activity (reports) |
| Team page | Teams team / LinkedIn company page | Team A: members, account, label, which team it reviews, lane |
| Role page | Job description | `agents/coder.md`, held by Hrongar and Ysolda |
| Messages | Messenger thread per agent and per team | Reports and issue #2 comments by that agent; chat with Lydia (Agent Chat) |

**Success criteria**

- Every agent's profile, presence and latest message open in one click from the people list, in under 2 seconds on the tailnet
- A presence change shows within 5 seconds
- Changing an agent's identity (name, role, team, personality, skills, memory) is a form or an editor, never a hand-edited table
- Nothing leaves the Netting server except calls the agents themselves already make (GitHub, Claude)

## Run 1 scope vs later

`Draft (not yet approved by Grant):` **Run 1 = view + draft edits** (**O1**).

| | Run 1 (recommended) | Run 2+ |
| --- | --- | --- |
| People, teams, roles | Read from `agents/teams.md` + role files (Iron) and the Netting core registry | Add, rename, retire; move between teams |
| Profile edits | Edit fields and files as drafts in Shared, with a diff | Write back as a branch + pull request Grant merges |
| Presence | Live from Netting core (fake in Run 1) | Custom status set by Grant ("on hold until Monday") |
| Messages | Read threads (reports, issue comments); Lydia chat per **O4** | Send to an agent; group threads per team |

## People (which agents)

`Draft:` (**O2** decides Run 1)

| Kind | Who | Setup lives today |
| --- | --- | --- |
| `iron` | Irileth (Planner), Lydia, Hrongar, Farengar (Team A); Belethor, Ysolda, Carlotta (Team B) | `agents/teams.md`, `agents/<role>.md`, claude.ai scheduled tasks |
| `chat` | Lydia in Agent Chat (memory, personality, skills files) | `tools/project-chat/` |
| `netting` | Netting core agents (voice agent) | Netting core config |
| `frag` | Thud, Batter, Quiver, plain Frag | Frag prompt packs |
| `claude-code` | Opted-in Claude Code projects on the PCs | Each project's `CLAUDE.md` + skills |

## Data model

Netting core owns this data. Zod schemas in `products/scramble/app/src/model/`; `Agent`, `Team` and `Role` are shared with Rapid and Burst (A).

```ts
Agent      { id, name, kind, avatar?, headline, roleId?, teamId?, accountId?, model?,
             branchPrefix?, label?, deviceId?, files: AgentFileRef[], presence: Presence, retired }
Role       { id, name, file: AgentFileRef }
Team       { id, name, accountId, labels: string[], reviewsTeamId?, members: AgentId[] }
AgentFileRef { id, agentId, kind: "role"|"personality"|"skills"|"memory"|"prompt"|"other",
             path, store: "repo"|"shared"|"local", rev, updatedAt }
Presence   { state: "working"|"idle"|"parked"|"blocked"|"offline", line?, runId?, taskId?, since }
Thread     { id, kind: "agent"|"team", subjectId, messages: Message[] }
Message    { id, threadId, from: AgentId | "grant", body, source: "issue"|"report"|"chat", url?, at }
AgentDraft { target: "field"|"file", targetId, baseRev, body, createdAt }
```

`accountId` and `taskId` are references only: account capacity and tasks belong to Rapid, runs to Burst.

## UI

Collide shell: top tab bar, full-height left sidebar with Scramble at its top, canvas, right sidebar, status bar. Inside Netting OS it sits above the lower taskbar. The left sidebar is a **people list** like Slack/Teams.

```
┌────────────────────────────────────────────────────────────────────────────┐
│ Tabs: Hrongar · Team A · Messages: Lydia · +                    🔍 Search   │
├───────────────┬────────────────────────────────────────┬───────────────────┤
│ SCRAMBLE      │  ┌──────┐  Hrongar                    │ Messages          │
│ Local|Shared  │  │avatar│  Coder · Team A · Main      │ Hrongar · T7 done │
│               │  └──────┘  ● Working on T7 jolt/run   │   "Tests pass …"  │
│ ▾ Team A      │  [Edit profile] [Message] [Workload→]  │ Farengar · review │
│   ● Lydia     │  About                                 │   "Two notes …"   │
│   ● Hrongar   │   Writes code to pass Lydia's tests …  │                   │
│   ○ Farengar  │  Skills  TypeScript · Electron · …     │ ───────────────── │
│ ▾ Team B      │  Experience  T1–T6 Jolt · T3 Shatter   │ [ Reply …       ] │
│   ⏸ Belethor  │  Files  coder.md · prompt · memory     │                   │
│   ○ Ysolda    │  Activity  sprint report 12-13 …       │                   │
│   ○ Carlotta  │                                        │                   │
│ ▾ Planner     │                                        │                   │
│   ○ Irileth   │                                        │                   │
│ Roles · Drafts│                                        │                   │
└───────────────┴────────────────────────────────────────┴───────────────────┘
```

**Views**

- **Profile** (default when a person is picked): LinkedIn-style sections: header (avatar, name, headline, presence, buttons), About (personality), Skills, Experience (tasks and runs done, read from Rapid and Burst), Files, Activity.
- **Team**: member grid with presence, the team's account and label, which team it reviews, lane.
- **Role**: the job description (role file) and who holds it; a change shows who it affects.
- **Messages**: one thread per agent and per team; Lydia chat per O4.
- **Edit profile**: form for the fields, Distill for the files; saves a draft.
- **Drafts**: every pending edit with a diff against the repo.
- **Directory** (Cards / Table): everyone at once, like a friends list grid.

**Right sidebar**: the open person's message thread (Slack-style), or Drafts.

## Local and Shared

`Draft:` repo-backed agents and drafts are Shared; Local = agents on this PC (`claude-code`, `chat`) as a filter (**O8**, same as Burst O9).

## Integrations

| App | How | Run |
| --- | --- | --- |
| Rapid | Workload → opens the agent in Rapid; Experience reads Rapid's tasks | 1 (links + read) |
| Burst | Schedule → opens the agent's lane in Burst; Experience reads Burst's runs | 1 (links + read) |
| Distill | Personality, skills and memory files open in Distill; save returns a draft | 1 |
| Jolt | Avatars and files through Jolt | 1 |
| Shatter | Open the agent's live session | 1 (link) |
| Agent Chat | Per **O4** | O4 |
| Hoard | Read-only people list and messages (contract test only) | Later |

## Netting core APIs it needs

| Endpoint | Purpose | In Run 1 |
| --- | --- | --- |
| `GET /api/agents`, `GET /api/agents/:id` | People and profiles | fake server |
| `GET /api/teams`, `GET /api/roles` | Teams and roles | fake server |
| `GET /api/agent-files/:id` | File body + rev | fake server |
| `GET /api/threads`, `GET /api/threads/:id` | Messages | fake server |
| `POST /api/agent-drafts`, `GET /api/agent-drafts` | Drafts | fake server |
| `WS /api/live` | Presence and new messages (shared with Rapid and Burst) | fake server |

## Tech stack

Same stack, shell and build as Collide: no new framework.

| Layer | Choice | Role |
| --- | --- | --- |
| App shell | Electron + React/TypeScript, the Collide shell (not Next.js) | Window, tabs, sidebars, settings, Local/Shared |
| Markdown | Collide's renderer (A) | Profile sections from files, message bodies |
| Diff | `diff` (BSD) (A) | Drafts |
| Validation | zod | Contract shared with the fake server, Rapid and Burst |
| Live | WebSocket | Presence, messages |
| Tests | Vitest, Playwright, Electron e2e (as Collide) | |
| Licence | AGPLv3 with dual licensing (**O13**) | |

## Design system

Collide `design-system/` unchanged, with Scramble's accent.

- **Icon** (`ICON-BRIEF.md`, **O12**): Draft: three speckle chevrons in a V climbing bottom-left to top-right, white on moss.
- **Accent**: Draft moss `#748464`.
- **Presence colours** (A): working = accent; idle = outline ink; parked = striped; blocked = signal red-orange; offline = graphite.
- **Avatars** (A): speckle pixel portraits on the 32 grid, one per agent (**O9**).
- **Prototype**: `products/netting/desktop/apps/scramble/` is the build reference.

## Storage

The app stores only view settings (`settings.json`). People, teams, presence and threads live in Netting core; drafts in Shared; repo files stay in the repo.

## Security

- No Claude or GitHub credentials are shown or stored; accounts appear by name only.
- Drafts never push. Write-back (Run 2) goes through a branch + PR Grant merges.
- Memory files stay on Netting, are never sent to a cloud AI by Scramble, and stay out of any public-repo export (A).

## Acceptance criteria

| # | Criterion | Check |
| --- | --- | --- |
| A1 | App starts from the Collide shell as Scramble (name, icon, accent), with Local/Shared | Electron e2e |
| A2 | People list groups the fixture agents by team with presence dots and status lines | Playwright |
| A3 | Profile shows header, About, Skills, Experience, Files and Activity matching the fixture `teams.md` and files | Playwright |
| A4 | Team and Role pages list the right members | Playwright |
| A5 | A presence or message event on the fake server shows in ≤ 5 s with no refresh | e2e with WS |
| A6 | Messages show each agent's and team's thread in time order with links to the source | Playwright |
| A7 | Edit profile and file edits create drafts in Shared with a correct diff; nothing is written to the repo | e2e (calls recorded) |
| A8 | Workload → Rapid, Schedule → Burst, Open in Distill and Session → Shatter make the right contract calls | e2e (calls recorded) |
| A9 | Search finds a person by name, role, team or skill | Playwright |
| A10 | Filters and open tabs survive a restart | Electron e2e |
| A11 | No network call leaves the tailnet / fake server host | e2e network log |
| A12 | Design-system tokens only; screenshots match the prototype within 2 % | Reviewer + `pnpm ref` |
| A13 | Rapid, Burst and Hoard read `GET /api/agents` from the same contract | Contract test |

## Build phases

| Phase | Deliverable | Done when |
| --- | --- | --- |
| 1. View + drafts | People list, profiles, teams, roles, messages (read), drafts, presence | A1–A13 |
| 2. Real Netting core | Repo poller, registry | Same specs pass against Netting core |
| 3. Write back | Drafts → branch + PR; add, rename, retire, move agents | Per O1, O10 |
| 4. Messenger | Send to agents, team threads, Agent Chat fold-in | Per O4 |
| 5. Mobile | Hoard people list and messages | Hoard's run |

**Out of scope (Run 1):** workload, assignments, usage and the queue (Rapid); schedules (Burst); sending messages; writing to the repo.

## Open questions

See `HANDOFF.md` → **Open decisions for Grant (O1–O14)**.
