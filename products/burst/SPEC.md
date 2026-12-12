# Burst — Feature Spec

2026-12-12 · Grant (plan chat). **Status: planning draft.** Decided items are marked *(Grant 2026-12-12)*. Everything else is a recommendation, marked `Draft (not yet approved by Grant):` or (A) for an assumption. Questions only Grant can answer are numbered **O1–O14** under Open questions. Tickets are not cut until they are answered.

## Goal

Burst is the calendar app in the Netting ecosystem. It shows **when every agent runs**: Project Iron's scheduled agents, Claude Code sessions on Grant's PCs, Netting server jobs and Frag sessions, on one time grid, across every device on the tailnet. Like every Netting app it is self-owned, and its data lives only on the user's own Netting server *(Grant 2026-12-12)*.

**Why a calendar and not a list.** Agent work has a time shape. It is cron schedules, run windows, 5-hour usage limits, overnight runs paced around business hours, and several agents sharing one PC or one Claude account. A list shows what ran. A time grid also shows what **overlaps**, what **is missed**, what **is running now** and **what's next**, and that is the question Grant asks each morning.

**What Burst shows**

| Item | Example | Shown as |
| --- | --- | --- |
| Scheduled run (recurring) | Lydia (Tester) 4:44 AM daily; Netting backup nightly | Planned block expanded from the schedule; becomes a run block when it fires |
| One-off task | "Collide Run 4 at 2:45 AM, 2026-11-20" | Single planned block |
| Live run | Hrongar coding T45 right now | Filled block that grows with the now-line |
| Run history | Every past run with status, duration, outputs | Past blocks; status colour; detail panel |
| Ad-hoc session | A Claude Code or Frag session Grant started by hand | Block placed at the time it really ran (no schedule) |
| Personal event | Grant's own appointments (see Personal events) | Separate layer, toggled on or off |

**Success criteria**

- Opening Burst shows today with every agent's planned and live runs in under 2 seconds on the tailnet
- A run's status changes in Burst within 5 seconds of the change on the device (live status)
- Every past run opens a detail panel with status, planned vs actual times, duration, logs, output files (in Jolt) and a link back to its session in Shatter
- Overlaps that break a rule (same device, same Claude account window and so on, see Conflicts) are flagged on the grid and listed
- Nothing leaves the Netting server: no Google, Apple or Microsoft calendar service is in the data path

## Run 1 scope vs later

`Draft (not yet approved by Grant):` **Run 1 is view-only**: schedules, live status and run history are read from their sources. Creating and editing schedules comes in Run 2. **O1** decides this.

| | Run 1 (recommended) | Run 2+ |
| --- | --- | --- |
| Schedules | Read from each source (Iron manifest, Claude Code hooks, systemd timers); shown, never written | Create, edit, pause/resume, delete from Burst; Burst writes back to the source or becomes the scheduler |
| Runs | History, live status, logs, outputs, links | Run now, Retry, Cancel |
| Personal events | Read-only layer (if **O4** says yes) | Create and edit in Burst |
| Conflicts | Detected and flagged | Suggest a free slot; drag a schedule to move it |
| Mobile | Hoard opens Burst's agenda (read-only) | Notifications (**O8**) |

**Why view-only first:** the schedules have several owners today: claude.ai scheduled tasks for Project Iron, Windows Task Scheduler or hand-started sessions on the PCs, and systemd on the server. Editing from Burst means writing back to every owner, or moving every schedule into Netting. That is a bigger decision (**O2**) than the calendar itself. A read-only Run 1 proves the data model and the views against real data first.

## Agents and scheduled items

An **agent** is anything that produces **runs** on a schedule or on demand. Burst knows four kinds:

| Kind | What it is | Where its schedule lives today | How Burst learns about runs (recommended) |
| --- | --- | --- | --- |
| `iron` | Project Iron agents: Irileth (Planner), Lydia (Tester), Hrongar (Coder), Farengar (Reviewer); Team B Belethor, Ysolda, Carlotta; named runs (Collide Run 4, Shatter Run 1) | claude.ai scheduled tasks (cloud sessions) | Cloud sessions can't reach Grant's PCs or Netting (dev plan, 2026-11-13). `Draft:` a checked-in manifest `agents/schedule.yaml` for planned times, plus a Netting poller that reads issue #2 comments, branch pushes and pull requests from the public repo for results (**O2**) |
| `claude-code` | Claude Code sessions on Grant's PCs, interactive or headless (`claude -p` started by a scheduler) | Started by hand, or Windows Task Scheduler | Claude Code hooks (SessionStart, Stop) call the **Netting Agent** on that PC, which posts run events to Netting core, the same pattern as Shatter D27 (**O3**) |
| `netting-job` | Server jobs on the Netting host: backups, sync, index, Headscale key checks, Jolt retention | systemd timers on the Netting host | Netting core reads its own timers and the journal directly |
| `frag` | Frag sessions (session creator + contextual AI) | Mostly ad hoc; no schedule | Frag posts session start and end to Netting core; shown as unscheduled runs |

**Scheduled item types:** `recurring` (cron or RRULE), `once` (a date and time), `manual` (no schedule; runs only appear in history).

## Data model

Netting core owns this data. Burst reads it through the API (see Netting core APIs). Zod schemas live in `products/burst/app/src/model/` and are shared with the fake server (A).

```
Device   { id, name, kind: pc | server | cloud | phone, headscaleNode?, os,
           online, lastSeen }
Agent    { id, name, kind: iron | claude-code | netting-job | frag,
           role?, team?, defaultDeviceId?, colour, scope: local | shared,
           source: { type, ref }, enabled }
Schedule { id, agentId, title, type: recurring | once | manual,
           cron?, rrule?, runAt?, tz,            // tz is IANA, e.g. America/Chicago
           expectedDurationMin?, deviceId, account?,   // account = Claude account (Team A/B)
           source: { type: iron-manifest | claude-trigger | task-scheduler | systemd | hook,
                     ref }, paused, scope }
Run      { id, scheduleId?, agentId, deviceId, account?,
           status: planned | queued | running | succeeded | failed |
                   cancelled | skipped | missed | parked,
           trigger: schedule | manual | retry | wake,
           plannedStart?, startedAt?, endedAt?, durationMs?, exitCode?,
           summary?, logRef, outputs: OutputRef[],
           sessionRef?,                          // Shatter session id / Claude session URL
           links?: { issue?, pullRequest?, branch? }, scope }
RunEvent { runId, seq, ts, type: queued | started | heartbeat | log | output |
           status | ended, payload }             // idempotent on (runId, seq)
OutputRef{ joltPath, scope, kind, bytes, sha256 }
Event    { id, calendarId, title, start, end, allDay, rrule?, location?, notes? }  // personal, CalDAV
Conflict { id, kind, runIds[], window: { start, end }, rule, severity }
```

**Rules**

- **Planned occurrences are expanded from schedules on request** (from/to window). They are not stored. A planned occurrence becomes a Run when its first RunEvent arrives.
- **Missed** = a planned occurrence whose start + grace (default 15 min (A)) has passed with no run. **Parked** = Project Iron's usage-limit stop, resumed later (as in the Collide handoffs).
- All times are stored in UTC and shown in the viewer's time zone (America/Chicago for Grant (A)). Cron expands in the schedule's own `tz`, so DST is handled at the source.
- **Local / Shared** *(every app shows both, Grant 2026-12-12)*: `Draft:` **Local** = runs on this device only, kept by the Netting Agent until shared. **Shared** = stored on Netting and visible from every device. Agent runs default to Shared; Frag sessions follow Frag's own default (Local) (**O9**).

## Conflicts and overlaps

A conflict is an overlap that breaks a rule. Plain overlap is normal (two agents on different PCs). `Draft:` default rules (**O7**):

| Rule | Example | Severity |
| --- | --- | --- |
| Same device over its concurrency limit (default 1 heavy run) | Two Claude Code builds on the server PC at 2:45 AM | Warning |
| Same Claude account in the same 5-hour usage window, over the budget | Hrongar and Farengar on Team A's account back to back past 75% | Warning |
| Same repo branch written by two runs | Two runs pushing `collide/run` | Error |
| Agent run on top of a personal event marked busy, or inside business hours | Coder run at 10 AM Tuesday | Info |
| Planned run missed, or a run that is still `running` past 2× its expected duration | Lydia 4:44 AM never started | Error |

Conflicts show as a badge on the blocks involved, a red-orange edge on the overlap window, and a **Conflicts** list (filter) in the left sidebar.

## UI

Same shell as Collide: top tab bar, left sidebar, canvas, right sidebar. Inside Netting it sits above the lower taskbar *(Netting layout, 2026-12-11)*.

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Tabs: Week of Dec 14 · Server PC lanes · +      [Today] ‹ › Day Week Month│
│                                                  Lanes: Off|Agent|Device  │
├─────────────┬────────────────────────────────────────┬───────────────────┤
│ Mini month  │ Mon     Tue     Wed     Thu     Fri    │ Run detail        │
│             │ 2:44 ▣ Hrongar (✓ 1h12)               │ Lydia · Tester    │
│ Local|Shared│ 4:44 ▣ Lydia   ▣ Lydia ✗              │ ✗ Failed  4:44–5:02│
│             │ ─────────── now ──────────────────────  │ Planned 4:44 · 18m│
│ Agents ▾    │ 9:00 ░ Grant: site visit (personal)    │ Device: cloud     │
│  Iron       │ ⚠ overlap: server-pc 2 runs           │ Schedule: daily   │
│  Claude Code│                                        │ Logs (tail, live) │
│  Netting    │                                        │ Outputs → Jolt    │
│  Frag       │                                        │ Summary → Distill │
│ Devices ▾   │                                        │ Open in Shatter   │
│ Status ▾    │                                        │ Issue #2 · PR     │
│ Conflicts 2 │                                        │ Next: Tue 4:44 …  │
│ Calendars ▾ │                                        │                   │
└─────────────┴────────────────────────────────────────┴───────────────────┘
```

**Views**

- **Day**: hour grid, 15-minute rows, now-line. Lanes off: blocks side by side where they overlap.
- **Week**: 7 columns (Mon–Sun (A)), the same block rules. The default view (A).
- **Month**: day cells with counts per status (✓ 12 · ✗ 1 · ⚠ 2) and the first 3 blocks; click opens Day.
- **Lanes** (Day and Week): one column per **agent** or per **device**, like a resource calendar. Answers "what is the server PC doing tonight".
- **Agenda** `Draft:` (list of the next 24 h) is the Hoard view and also a desktop tab (A).

**Blocks**: planned = outline; running = filled with a live edge; succeeded = filled; failed = signal red-orange; missed = dashed outline; parked = striped. Agent colour on the left edge. A run shorter than its row height still shows at a minimum height.

**Left sidebar**: mini month; Local / Shared; filters (agents grouped by kind, devices, status, Conflicts, personal calendars), each with a checkbox and a solo click.

**Right sidebar: run detail panel**: agent, role, status chip; planned vs actual start, duration, device, trigger, account; schedule in words ("Daily 4:44 AM Central") and the next 5 occurrences; **Logs** (last 200 lines, live while running, Open full log); **Outputs** (Jolt files, opened in Jolt); **Summary** with **Send to Distill**; **Open in Shatter** (sessionRef); GitHub links for `iron` runs; the conflicts this run is part of.

## Personal events

*(O4, O5)* `Draft (not yet approved by Grant):` personal events live in a **CalDAV server on the Netting host**, and Burst is a CalDAV client.

| Option | How | For | Against |
| --- | --- | --- | --- |
| **a. CalDAV on Netting (recommended)** | Radicale (GPLv3, small Python service) behind Netting's HTTPS on the tailnet | Phones' own calendars (iOS, Android via DAVx5), Thunderbird and Burst all share one self-hosted store; open standard, easy export; the off-Google/Apple/Microsoft audience gets a real replacement | One more service to run; iOS needs the private CA profile (already required for Hoard) |
| b. Netting-only store | Events in Netting core's own database, Burst API only | Simplest; one data model | Only Burst and Hoard can see events; no phone calendar sync |
| c. No personal events | Agent runs only | Smallest Run 1 | Can't show runs against Grant's own time |

With **a**, agent runs are **not** written into CalDAV by default (too noisy). An optional read-only `.ics` feed of agent schedules can follow later (**O5**). Moving off Outlook or Google would be a one-time `.ics` import (Run 2+).

## Integrations

| App | What Burst does with it | Run |
| --- | --- | --- |
| **Shatter** | **Open in Shatter** opens the run's session (sessionRef). Shatter can open Burst in its viewing area as a Netting app | 1 |
| **Jolt** | Run outputs are Jolt files under `Shared/Burst/runs/<date>/<runId>/` (A); the panel lists them and opens them in Jolt; Jolt is the file picker | 1 |
| **Distill** | **Send to Distill** appends the run summary to a note (per run, or into a daily "Agent log" note (**O10**)) | 1 (button) / 2 (automatic) |
| **Frag** | Frag sessions show as runs. `Draft:` later, Frag can explain a failed run from its logs | 1 (show) / 2 (ask) |
| **Hoard** | Agenda (next 24 h + failures since the last open) and run detail, read-only. Notifications for failed, missed and conflict (**O8**) | 1 (view) / later (notify) |
| **Netting** | Data, ingestion, live status, CalDAV (below) | 1 |

## Netting core APIs it needs

Served by Netting core on the tailnet over HTTPS with the private CA. The path prefix is `/api` (A), the port is [Netting core port] (**O11**), auth uses the Netting device token like the other apps (A). **Run 1 builds against this contract and a fake Netting server** with fixture data, the same approach Hoard chose *(Hoard Run 1 decision, 2026-12-11)*.

| Need | Endpoint (Draft) | Notes |
| --- | --- | --- |
| Devices, agents | `GET /api/devices`, `GET /api/agents` | Online state from Headscale |
| Schedule store | `GET /api/schedules`, `GET /api/schedules/:id` | Run 2: `POST`, `PATCH`, `POST /:id/pause`, `/:id/resume`, `DELETE` |
| Occurrences | `GET /api/occurrences?from&to&agent&device` | Planned blocks expanded server-side (cron + tz) so Burst and Hoard agree |
| Runs | `GET /api/runs?from&to&agent&device&status`, `GET /api/runs/:id` | Paged; history retention per **O12** |
| Logs | `GET /api/runs/:id/log?tail=200`, full log download | Log storage per **O12** |
| Run events (ingest) | `POST /api/run-events` | Netting Agent, hooks, pollers; idempotent on (runId, seq) |
| Live status | `WS /api/live` topics `runs`, `devices`, `conflicts` | Burst reconnects and back-fills from `GET /api/runs?since=` |
| Conflicts | `GET /api/conflicts?from&to` | Rules engine in Netting core, so Hoard gets the same answer |
| Personal events | `/dav/` (CalDAV, proxied Radicale) | If **O4** = a |
| Jolt | Existing Jolt API | Outputs and file picker |

**Ingestion adapters (Netting core work, not the Burst app):** Iron manifest + GitHub poller; Claude Code hook script → Netting Agent; systemd timer and journal reader; Frag session events. Run 1 ships the hook script and fixture-producing stubs only (A) (**O2**, **O3**).

## Tech stack

Same stack, shell and build as Collide *(Grant 2026-12-12)*: no new framework.

| Layer | Choice | Role |
| --- | --- | --- |
| App shell | Electron + React/TypeScript, the Collide shell (not Next.js) | Window, tabs, sidebars, settings, Local/Shared |
| Calendar grid | Own React components on the Collide design system (A) | Day, Week, Month, Lanes; no paid calendar library. Any new dependency needs Planner approval |
| Recurrence | `cron-parser` (MIT) + `rrule` (BSD) (A) | Fixture expansion in the fake server; same code Netting core uses |
| Time zones | `Intl` + `date-fns-tz` (MIT) (A) | Display in the viewer's zone |
| CalDAV client | `tsdav` (MIT) (A) | Personal events, if **O4** = a |
| Live | WebSocket | Live status |
| Validation | zod | API contract, shared with the fake server |
| Tests | Vitest, Playwright, Electron e2e (as Collide) | |
| Licence | AGPLv3 with dual licensing, like the other Netting apps *(Grant 2026-12-12)* | Every dependency must be AGPL-compatible |

## Design system

Use Collide's `design-system/` (tokens, components, glass panels, density) unchanged, with Burst's accent in place of the app accent.

- **Icon** *(Grant 2026-12-12)*: three diagonal speckle streaks (top-left to bottom-right) on a diagonal burst line, white on **mauve-gray**, heavily speckled pixel art like Collide and Netting; plus a black-on-transparent set. Goes in `design/app-icons/Burst/` with `white-on-mauve/` and `black-on-transparent/`; status Draft until Grant marks it complete. The coloured icon is for outside the app; inside the app the mark uses the text colour (icon rules, 2026-12-10).
- **Accent**: mauve-gray `#8F8793` (Grant 2026-12-12, from the icon set).
- **Status colours** (A): succeeded uses steel; failed uses signal red-orange (the one-per-view rule is relaxed for failures (A)); running uses the Burst accent; missed and planned use outline ink.
- **Prototype**: a clickable Burst prototype from the prototype chat (same process as Jolt, Hoard and Distill) is the build reference. Reference specs are written against it before code, as in the Collide run.

## Storage

Nothing is stored by the Burst app beyond view settings (`settings.json`: last view, filters, lanes, open tabs). Runs, schedules and logs live in Netting core. Outputs live in Jolt. Personal events live in CalDAV.

## Acceptance criteria

Run 1 is Done when every row passes on the run branch against the fake Netting server, and the Windows rows pass on Grant's PC.

| # | Criterion | Check |
| --- | --- | --- |
| A1 | App starts from the Collide shell as Burst (name, icon, accent), with Local/Shared in the sidebar | Electron e2e |
| A2 | Day, Week and Month show the fixture week's planned, running and past runs at the right times in America/Chicago, including across a DST change | Playwright, fixture with a DST week |
| A3 | Lanes by agent and by device show one column each; overlap within a lane stacks side by side | Playwright |
| A4 | Filters by agent, kind, device, status and Local/Shared change the grid with no reload; state survives a restart | Playwright + Electron e2e |
| A5 | A run event posted to the fake server moves its block from planned → running → succeeded or failed in ≤ 5 s with no refresh | e2e with WS |
| A6 | A planned occurrence with no run 15 min past its start shows as missed | Unit + e2e (fake clock) |
| A7 | Run detail shows status, planned vs actual, duration, device, trigger, schedule in words, next 5 occurrences, the log tail (live while running), outputs and links | Playwright |
| A8 | Outputs open in Jolt; Open in Shatter opens the session; Send to Distill sends the summary (contract calls verified against the fake server) | e2e (calls recorded) |
| A9 | The conflict rules flag the fixture's overlaps (one per rule) and list them under Conflicts; non-conflicting overlaps are not flagged | Unit (rules) + Playwright |
| A10 | Personal events from a CalDAV fixture show as their own layer and can be hidden (only if **O4** = a) | e2e against a test Radicale |
| A11 | Week view with 500 runs renders in < 1 s; scrolling 12 months of Month view stays responsive | Perf test |
| A12 | No network call leaves the tailnet / fake server host (no Google, Apple or Microsoft endpoints, no CDN fonts) | e2e network log |
| A13 | Every UI element uses design-system tokens and components; screenshots match the Burst prototype within the Collide tolerance (2 %) | Reviewer + `pnpm ref` |
| A14 | Hoard can load `GET /api/occurrences` and `GET /api/runs/:id` from the same contract (contract test only; Hoard UI is Hoard's run) | Contract test |

## Build phases

| Phase | Deliverable | Done when |
| --- | --- | --- |
| 1. View-only Burst | Shell, contract + fake server, Day/Week/Month/Lanes, filters, detail panel, live status, conflicts | A1–A9, A11–A14 |
| 2. Personal layer | CalDAV read-only layer (if O4 = a) | A10 |
| 3. Real Netting core | Ingestion adapters, real endpoints, retention | The same specs pass against Netting core |
| 4. Edit | Create, edit, pause, move schedules; Run now / Retry / Cancel | Per O1/O2 |
| 5. Mobile + notify | Hoard agenda and notifications | Per O8 |

**Out of scope (Run 1):** creating or editing schedules, Run now/Retry/Cancel, personal-event editing, notifications, ingestion from real sources (except the hook script), Google/Outlook import, shared calendars between users, AI features.

## Open questions

See `HANDOFF.md` → **Open decisions for Grant (O1–O14)**. Tickets are cut after Grant answers them.
