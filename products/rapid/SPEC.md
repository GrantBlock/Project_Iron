# Rapid — Feature Spec

2026-12-13 · Grant (process chat). **Status: planning draft v1 (starting draft for the plan chat).** Decided items are marked *(Grant 2026-12-13)*. Everything else is a recommendation, marked `Draft (not yet approved by Grant):` or (A) for an assumption. Questions only Grant can answer are numbered **O1–O14** in `HANDOFF.md`. Tickets are not cut until they are answered.

## Goal

Rapid is the project management tool for the agents. It edits their **workload and resource allocation** *(Grant 2026-12-13)*: which goals exist, how they break down into roadmaps, specs and tasks, which agent and account carries each task, and whether the load fits the capacity. It is modelled on **Venn diagrams, task roadmaps, specifications and large goals** (monday.com, Lucid) *(Grant 2026-12-13)*. Like every Netting app it is self-owned, and its data lives only on the user's own Netting server.

| Rapid edits | Rapid reads (owned elsewhere) |
| --- | --- |
| Goals, roadmap items, spec links, tasks, assignments, estimates, run queue order, account capacity and the 75 % stop rule, team lanes per run | Agents, teams and roles (**Scramble**); schedules and actual runs (**Burst**) |

**Why these four models.** Today the plan is spread across `docs/app-roadmap.md` (large goals and order), each `products/<app>/SPEC.md` (specifications), `HANDOFF.md` boards and `tickets/` (tasks), `docs/run-queue.md` (allocation to nights) and the Rate-by-plan table (capacity). Each model shows one layer:

| Model | Like | Shows | Built from today's files |
| --- | --- | --- | --- |
| **Goals** | Large goals / OKRs | Phase 1 for every app, Netting OS connected; progress rolled up from tasks | `docs/app-roadmap.md` |
| **Roadmap** | monday.com timeline / Lucid roadmap | Apps and runs as bars in queue order, dependencies as arrows | `docs/app-roadmap.md`, `docs/run-queue.md` |
| **Specifications** | Spec documents linked to work | Each SPEC with its acceptance rows (A1…) and open questions (O…), and which tasks cover which rows | `products/*/SPEC.md`, `HANDOFF.md` |
| **Tasks** | monday.com board | Board rows (T, B, H, SC, RA…) with status, assignee, estimate, branch | `HANDOFF.md` boards, `tickets/`, `PROGRESS.md` |
| **Venn** | Lucid Venn diagram | Overlap between sets: which tasks touch the same files (lane clashes), which agents share an account, which goals share a task | Board + file paths + `agents/teams.md` |
| **Capacity** | Resource / workload view | Per account and team: estimated task load vs usage windows left before the weekly reset, at the 75 % line | Rate-by-plan table, reports |

**Success criteria**

- One screen answers "what is each agent working on this week, and does it fit the usage we have left"
- Every task links to its goal, its spec rows and its assignee; nothing is orphaned
- A lane clash (two teams changing the same files in one run) is shown before the run, not found after
- Nothing leaves the Netting server

## Run 1 scope vs later

`Draft (not yet approved by Grant):` **Run 1 = view + draft plans** (**O1**). Rapid reads today's files and lets Grant rearrange the plan as a **draft**, which goes to Irileth to apply in a planning session.

| | Run 1 (recommended) | Run 2+ |
| --- | --- | --- |
| Goals, roadmap, specs, tasks | Read from the repo files | Create and edit in Rapid; write back as a branch + PR |
| Allocation | Drag tasks between agents, teams and runs as a **draft plan**; see the capacity change | Apply directly through Netting core when it is the scheduler |
| Queue | Read; reorder as a draft | Write `docs/run-queue.md` |
| Capacity | Estimates from the Rate-by-plan table + report usage | Live from Netting core |
| Venn | Lane clashes and shared accounts | Custom sets Grant defines |
| Hand-off | **Send draft to Irileth**: a ready Planner prompt + diff of the files it changes | Automatic |

## Data model

Netting core owns this data. Zod schemas in `products/rapid/app/src/model/`; `Agent`, `Team` come from Scramble's contract, `Run` from Burst's (A).

```ts
Goal        { id, title, description?, ownerApp?, progress /* rolled up */, items: RoadmapItemId[] }
RoadmapItem { id, goalId, app, run /* "Jolt Run 1" */, order, dependsOn: RoadmapItemId[],
              window?, status: "planned"|"ready"|"running"|"done"|"parked" }
SpecRef     { app, path, rev, acceptance: { id, text }[], open: { id, text, answered }[] }
Task        { id /* "T7" */, app, roadmapItemId, title, acceptanceIds: string[], dependsOn: string[],
              assigneeId?, teamId?, estimateMin?, branch?, files: string[], status }
Assignment  { taskId, agentId, teamId, runId?, plannedWindow? }
Capacity    { accountId, plan, windowsLeft, percentUsed, stopAt: 75, weeklyResetAt }
Lane        { runId, teamId, folders: string[] }
Clash       { kind: "files"|"account"|"dependency", taskIds: string[], detail }
PlanDraft   { id, changes: Change[], createdAt, plannerPrompt, fileDiffs }
```

## UI

Collide shell: top tab bar, full-height left sidebar with Rapid at its top, canvas, right sidebar, status bar. Inside Netting OS it sits above the lower taskbar.

```
┌────────────────────────────────────────────────────────────────────────────┐
│ Tabs: Goals · Roadmap · Jolt Run 1 board · Venn: lanes · +   Draft ● 3 edits│
├─────────────┬──────────────────────────────────────────┬───────────────────┤
│ RAPID       │ Roadmap        Dec 14   15   16   17  …   │ Task T7           │
│ Local|Shared│ Frag Run 1  ███████                       │ Jolt · Clipboard  │
│             │ Jolt Run 1        ██████████ ← Frag        │ Goal: Phase 1     │
│ Goals       │ Distill R1             ███████████         │ Spec: A5, A6      │
│ Roadmap     │ Hoard R1                       ███████     │ Assignee Hrongar  │
│ Specs       │ Netting OS                          ██████ │ Team A · Main     │
│ Tasks       │ Burst R1                                 ██│ Est 35 min        │
│ Venn        │ Scramble · Rapid                         ░░│ Files src/clip/…  │
│ Capacity    │                                          │ ⚠ clash with D4   │
│ ─────────── │ Capacity  Main ████████░ 62 %  Work ███░ │ [Move to Team B]  │
│ Draft plan 3│                                          │ [Send to Irileth] │
└─────────────┴──────────────────────────────────────────┴───────────────────┘
```

**Views**: Goals (cards with progress), Roadmap (timeline bars with dependency arrows), Specs (SPEC list → acceptance rows × tasks coverage grid, open questions), Tasks (board grouped by status, assignee or team, monday.com style), Venn (two or three sets: tasks by files, agents by account, goals by task; overlaps clickable), Capacity (load vs windows left per account and team).

**Right sidebar**: the selected task, goal or set: links, assignee (→ Scramble), slot (→ Burst), clashes, actions that add to the draft plan.

**Draft plan**: every pending change, the files it would edit, and **Send to Irileth**.

## Local and Shared

`Draft:` all plan data is Shared; Local = "tasks on this PC's runs" as a filter (**O8**).

## Integrations

| App | How | Run |
| --- | --- | --- |
| Scramble | Assignee → profile; reads Agent, Team, Role | 1 |
| Burst | Planned window → Burst slot; reads actual runs for actual vs estimate | 1 (links + read) |
| Distill | Open a SPEC or ticket in Distill; drafts come back | 1 |
| Jolt | Specs, tickets and outputs through Jolt | 1 |
| Shatter | Open a running task's session | 1 (link) |
| Hoard | Read-only goals and capacity (contract test only) | Later |

## Netting core APIs it needs

| Endpoint | Purpose | In Run 1 |
| --- | --- | --- |
| `GET /api/goals`, `/api/roadmap`, `/api/specs`, `/api/tasks` | Plan layers | fake server |
| `GET /api/capacity`, `GET /api/lanes`, `GET /api/clashes` | Load and overlaps | fake server |
| `POST /api/plan-drafts`, `GET /api/plan-drafts/:id` | Draft plans + Planner prompt | fake server |
| `GET /api/agents`, `/api/teams` (Scramble), `GET /api/runs` (Burst) | Shared | fake server |
| `WS /api/live` | Task status, capacity changes | fake server |

## Tech stack

Same stack, shell and build as Collide: no new framework.

| Layer | Choice | Role |
| --- | --- | --- |
| App shell | Electron + React/TypeScript, the Collide shell (not Next.js) | |
| Timeline, board, Venn | Own React + SVG components on the design system (A); no paid diagram library (**O10**) | |
| Drag and drop | `@dnd-kit` (MIT) (A) | Allocation |
| Markdown tables | `remark` + `remark-gfm` (MIT) (A) | Parse roadmap, queue, boards, SPEC rows |
| Validation, live, tests | zod, WebSocket, Vitest + Playwright + Electron e2e | |
| Licence | AGPLv3 with dual licensing (**O13**) | |

## Design system

Collide `design-system/` unchanged, with Rapid's accent.

- **Icon** (`ICON-BRIEF.md`, **O12**): Draft: three overlapping speckle circles (Venn), solid centre, white on cobalt.
- **Accent**: Draft cobalt `#345CC4`.
- **Status colours** (A): same as Burst (running = accent, done = steel, failed/clash = signal red-orange, planned = outline).
- **Prototype**: `products/netting/desktop/apps/rapid/` is the build reference.

## Storage

The app stores only view settings (`settings.json`). Plan data lives in Netting core, mirrored from the repo files; draft plans in Shared.

## Acceptance criteria

| # | Criterion | Check |
| --- | --- | --- |
| A1 | App starts from the Collide shell as Rapid (name, icon, accent), with Local/Shared | Electron e2e |
| A2 | Parsers read fixture copies of `app-roadmap.md`, `run-queue.md`, a SPEC and a HANDOFF board into the model with no lost rows | Unit |
| A3 | Goals show progress rolled up from their tasks | Playwright |
| A4 | Roadmap shows runs in queue order with dependency arrows | Playwright |
| A5 | Specs coverage grid shows which tasks cover which acceptance rows, and flags uncovered rows and unanswered O-questions | Playwright |
| A6 | Tasks board groups by status, assignee and team | Playwright |
| A7 | Venn shows the fixture's file clash and shared-account overlap; clicking an overlap lists its tasks | Playwright |
| A8 | Capacity shows estimated load vs windows left per account at the 75 % line; moving a task changes it at once | Playwright |
| A9 | Every move adds to the draft plan; Send to Irileth produces a Planner prompt and the file diffs; nothing is written to the repo | e2e (calls recorded) |
| A10 | Assignee → Scramble, Slot → Burst, Open in Distill make the right contract calls | e2e (calls recorded) |
| A11 | No network call leaves the tailnet / fake server host | e2e network log |
| A12 | Design-system tokens only; screenshots match the prototype within 2 % | Reviewer + `pnpm ref` |
| A13 | Burst and Hoard read `GET /api/tasks` from the same contract | Contract test |

## Build phases

| Phase | Deliverable | Done when |
| --- | --- | --- |
| 1. View + draft plans | Parsers, contract + fake server, six views, draft plan, Send to Irileth | A1–A13 |
| 2. Real Netting core | Repo poller (shared), live capacity | Same specs pass against Netting core |
| 3. Write back | Draft plan → branch + PR | Per O1 |
| 4. Direct allocation | Assign and queue through Netting core as scheduler | Burst O2 c |

**Out of scope (Run 1):** editing agents (Scramble), editing schedules (Burst), writing to the repo, AI suggestions for allocation (**O9**).

## Open questions

See `HANDOFF.md` → **Open decisions for Grant (O1–O14)**.
