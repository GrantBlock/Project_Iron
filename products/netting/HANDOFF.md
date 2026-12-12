# Netting — Run 1 Starting Handoff (planning, not scheduled)

Updated 2026-12-12 by the plan chat (Grant). **Nothing built. Brief: `SPEC.md` (this folder).** Grant's decisions in this file are marked *(Grant 2026-12-12)*; everything else is `Draft (not yet approved by Grant):` or (A). **Blocked on Grant:** the conflicts C1–C28 and OPEN N1–N26 in `SPEC.md` §9. Tickets are not cut until they are answered. Queue slot: `docs/run-queue.md` item 6 (after Hoard, before Burst).

## Goal

Netting is the hub every other app depends on: an always-on, self-hosted private server and AI orchestrator that connects the apps and unifies the PCs *(Grant 2026-12-12)*. It is for people who want off Google, Apple and Microsoft. Everything is self-owned and the data lives only on the user's own server.

This handoff and `SPEC.md` define the **contracts the app handoffs plug into**: identity, devices, files, clips, sessions, schedules, AI, voice and remote connections. Every app run so far (Collide, Shatter, Frag) and every planned one (Jolt, Distill, Hoard, Burst) builds against a fake Netting. Netting's Run 1 replaces those fakes with the real core. The fakes do not agree with each other yet (SPEC §9, C1–C13), so the first job is one contract.

**Decided (Grant 2026-12-12)**

- **Components:** Netting core (server), Netting Agent (lightweight app on each PC), access clients (desktop browser, iPad, phone through Hoard) and the Netting desktop app.
- **Desktop app layout:** a copy of the Shatter design, with a Windows-style lower taskbar for the applications and the upper tab bar kept for each app's own tabs.
- **Host:** Linux on a dedicated or partly dedicated PC. A Linux VM under Windows is for testing only. A dedicated PC is the isolated setup, and it allows Netting hardware sales later.
- **Network:** self-hosted Headscale control server; Headscale's built-in DERP relay on the host, plus peer relays (planned; no second-location device yet); fail2ban on port 443.
- **Remote view:** VNC servers on each PC run only on request and are viewed through noVNC; the websockify bridge runs on core.
- **Agent:** Windows and Linux first, macOS later. Jobs: registration and auth, online status, CPU/GPU/RAM/storage reporting, authorized drives and folders, app launch and window streaming, local clip capture for Jolt with the password/key filter, AI workload hosting.
- **3D on the host:** parametric modeling plus opening and manipulating mesh files only.
- **Storage:** about 2 TB at the start. Backups are deferred to a later phase.
- **AI:** Netting core does all AI processing for every app. The AI service is configurable per user. Offline (no Netting host), apps show no AI actions unless connected to Claude.
- **Voice:** built into core and self-hosted only (Parakeet on the host). Its first use is talking through open issues from Hoard. No ElevenLabs or other providers until the stack is chosen.
- **Licensing:** Netting core, Collide, Frag and Jolt are AGPLv3 with dual licensing (the commercial licence comes only from Grant). The Agent, SDK and API are Apache-2.0. Shatter and designengineering.ai are proprietary. Enterprise is supplied on hardware as a completely private AI orchestrator that custom apps are built to use.
- **Stack:** React (the same as Collide), not Next.js.
- **Ecosystem:** Shatter (remote desktop and app environments, proprietary, the homebase), Collide (Markdown and snip markup), Frag (session creator and contextual AI storage, Take shot), Jolt (Local/Shared file explorer; owns clipboard history), Distill (notes, Obsidian-compatible; a user of the agent for editing context), Burst (calendar of planned Project Iron tasks across the 5-hour session windows), Hoard (mobile PWA).

## Run 1 scope vs later phases

`Draft (not yet approved by Grant):` Run 1 makes Netting core and the Agent real for the contracts the apps already build against. Run 1 adds no new app features. **N1** decides the size and whether Run 1 splits into 1a and 1b. With V1–V9 the board is about 25 tasks, roughly 2 nights on Max 5x at the measured rate (`docs/app-roadmap.md`) (A).

| Area | Run 1 (recommended) | Later |
| --- | --- | --- |
| Contract | `packages/netting-api` (OpenAPI 3.1 + zod), reconciled from the app drafts after C1–C13 are answered; contract tests that every app fake also runs | Versioned `/v2` only when a breaking change is needed |
| Identity | Users (per N13), device pairing, device tokens with scopes, app tokens through the Agent, revoke | SSO for enterprise hardware; multi-tenant |
| Devices | Registry from Headscale, Agent heartbeat, CPU/GPU/RAM/storage reports, direct or relayed path | Fleet views for enterprise |
| Files | Shared store (about 2 TB), versions for .jolt, trash, resumable uploads, quota, change feed | Per-file encryption (J6), version history for plain files (Netting OPEN 4), backups |
| Clips | Pinned clips, peer-pull relay; Agent capture and `@netting/clip-filter` | Linux Wayland capture parity (N18) |
| Sessions | Session store for Shatter and Frag sessions (schemas owned by those apps) | Session-scoped views across apps |
| AI | AI service router: one configured service per user, streaming, the offline rule | Agent-hosted AI workloads (local models on PCs) |
| Voice | V1–V9 from `VOICE.md` *(Grant 2026-12-12: in Run 1)* | More voices, other languages |
| Remote | VNC on request through the Agent, websockify on core, mobile-port proxy | Window streaming of single apps (N8); 3D apps on the host (N12) |
| Schedules | Burst schedule store, occurrences, runs, run-event ingest, conflict rules (Burst B09 module) | Netting as the scheduler (Burst O2 c); CalDAV (Burst O4) |
| Desktop app | Shell with taskbar and tab bar, Netting hub screens (devices, services, pairing, AI, storage) | Theming per user, kiosk mode for hardware sales |
| Install | Host installer (Linux), Agent installers (Windows offline, Linux) | macOS Agent; Netting hardware image |
| Network | Headscale + embedded DERP on the host, fail2ban | Peer relays at a second location; backups |

## Components and boundaries

**Who owns what.** "Owns" = defines the schema and the UI. "Stores" = where the bytes live. Decided rows are marked; the rest is Draft.

| Thing | Owns (schema, UI) | Stores | Captures or creates | Notes |
| --- | --- | --- | --- | --- |
| Shared files | Jolt (explorer, conflict window) *(Grant 2026-12-11/12)* | Netting core, Shared store | Any app through Jolt's contract | Other apps insert links to Jolt paths, not copies *(Grant 2026-12-12)* |
| Local files | Jolt (This PC tree, J1) | The PC | The PC's apps | Other PCs see them only through that PC's Agent (J1). Scope vs "authorized folders" is C28 |
| Clipboard history | Jolt *(Grant 2026-12-11)* | Each PC's Agent (unpinned); core (pinned) *(decided)* | Agent captures and filters *(decided)* | Shatter's own clip store stays until its next run (J11, C7) |
| .jolt format | `@netting/jolt-format` (Apache-2.0) *(Grant 2026-12-12)* | Shared store; core keeps .jolt version history *(decided)* | Collide, Frag, Agent, core | Location of the package: Netting OPEN 5 |
| Shatter sessions | Shatter | Draft: core session store (C10) | Shatter | Today: the Shatter host's `%USERPROFILE%\Shatter\sessions\` |
| Frag sessions | Frag | Local on the PC; Shared copies Draft: core session store (C9) | Frag, Hoard (notes, Ask), voice (talk-throughs) | Today: Frag host on 3700 (`packages/scope`) |
| Remote connections | Shatter (UI); core (broker) | Ephemeral on core | Shatter requests; Agent starts the VNC server | View only by default (Shatter improvement 4) |
| Mobile ports | Shatter creates them (Hoard OPEN-20) | Core port registry and proxy | Shatter only in Run 1 | C11, C23 |
| Notes | Distill | Plain `.md` in Local or Shared libraries through Jolt *(Distill: no store of its own)* | Distill, Hoard (Distill web build), voice Answers | Index is a per-PC cache |
| Schedules, runs | Burst (views) | Core schedule store *(Burst SPEC)* | Iron manifest poller, Agent hooks, systemd, Frag events | Burst Run 1 is view-only (O1) |
| Personal events | Burst | CalDAV (Radicale) on the host (Burst O4 a) | Burst, phone calendars | Read-only in Burst Run 1 |
| AI | Netting core *(Grant 2026-12-12)* | Request log on core (ids only) | Every app | Per-user service setting |
| Voice | Netting core *(Grant 2026-12-12)* | Session record in Frag storage *(VOICE)* | Hoard (client) | Self-hosted only |
| Devices, users, tokens | Netting core | Core | Pairing in the desktop app or dashboard (C14) | Secrets never sync (SPEC §6) |
| Conflict window | Jolt *(Grant 2026-12-12)* | n/a | Any app through the Agent | C12 |

**Process boundaries (Draft):** apps never read core's database or the Shared store's disk directly. They use the contract only. The Agent is the only Netting process on a PC. Core is the only process on the host that talks to Headscale's API. The speech service talks only to core.

## Build order across Netting and the apps

`Draft (not yet approved by Grant):` this keeps Grant's queue order (`docs/run-queue.md`) and adds one step, **N2**: write the shared contract package before Jolt Run 1, so that Jolt, Distill, Hoard and Burst build their fakes from one contract instead of four.

| # | Step | Builds against | Unblocks |
| --- | --- | --- | --- |
| 0 | **N2 (proposed):** `packages/netting-api` contract-only task, reconciling C1–C13; one shared fake server from it | — | Every fake below |
| 1 | Frag Run 1 (done 2026-12-12, `frag/run`) | Its own engine stub | — |
| 2 | Jolt Run 1 (queue 3) | Fake core + fake Agent (shared fake if step 0 runs) | `@netting/jolt-client`, `@netting/clip-filter`, `@netting/jolt-format` |
| 3 | Distill Run 1 (queue 4a) | Fake core + Jolt fakes | — |
| 4 | Hoard Run 1 (queue 4) | Fake core (`packages/netting-api` is Hoard's H2) | `packages/netting-client` |
| 5 | Shatter Run 2 (queue 5) | Shatter host as today | Frag in Shatter, Collide tab type |
| 6 | **Netting Run 1** (queue 6) | Real host, real Agents | Real core for every app |
| 7 | Burst Run 1 (queue 7) | Fake core, or real core if step 6 is done (Burst O11) | — |
| 8 | App hookup runs: Jolt J10 (Collide, Shatter, Frag wiring), Shatter migrates its clipboard (J11) and sessions (C10), Frag Shared sessions to core (C9), Collide Connected mode to core, Distill and Hoard swap the fake for core | Real core | — |
| 9 | Netting Run 2: window streaming, Agent AI workloads, peer relays, backups, macOS Agent | Real core | Hardware sales |

## Draft board (not yet approved by Grant)

N = Netting core and Agent; V = voice (`VOICE.md`, unchanged). Acceptance rows are below (NA1–NA16).

| ID | Task | Acceptance | Depends on | Must/Stretch (Draft) |
| --- | --- | --- | --- | --- |
| N01 | Scaffold `products/netting/core/`, `agent/`, `app/` (desktop), configs, SPDX headers per licence, `__netting` test hook | Empty core answers health; Agent and app smoke tests pass | — | Must |
| N02 | `packages/netting-api` (OpenAPI 3.1 + zod) and `packages/netting-client`; contract tests every app fake also runs | Every app's recorded contract calls validate against the schema | N01, C1–C13 answered | Must |
| N03 | Identity: users, pairing codes, device tokens with scopes, app tokens, revoke | NA4, NA5 | N02 | Must |
| N04 | Device registry: Headscale API, Agent heartbeat, metrics, path | NA3 | N03 | Must |
| N05 | Event feed (SSE, resume) | Events arrive within 1 s; a reconnect back-fills with no gap | N02 | Must |
| N06 | Shared store: files, versions (.jolt), trash, resumable uploads, quota | NA6, NA15 | N03, N05 | Must |
| N07 | Clips: pinned store, peer-pull relay | NA7 | N06 | Must |
| N08 | Session store (Shatter, Frag kinds) | Both apps' fixture sessions round-trip; scope rules hold | N06 | Stretch |
| N09 | AI service router | NA8 | N03 | Must |
| N10 | Agent (Windows, Linux): enrol, heartbeat, metrics, authorized roots, clip capture and filter, local app API, app registration | NA3, NA7 | N03, N04 | Must |
| N11 | Remote connections: VNC on request, websockify on core, port registry and proxy | NA11 | N10 | Stretch |
| N12 | Schedule store: schedules, occurrences, runs, run-event ingest, conflict rules | Burst A14 contract test against real core | N05 | Stretch |
| N13 | Desktop app: shell, taskbar, tab bar, hub screens | NA13 | N03, N04 | Must |
| N14 | Install: host installer, Agent installers | NA1, NA3 | N10 | Must |
| N15 | Security suite: binding, Host header, egress, never-sync, secrets scan | NA2, NA12, NA14 | N06, N10 | Must |
| V1–V9 | Voice (`VOICE.md` board) | NA10 | N05, N06, N09 | Must *(Grant: in Run 1)*; split per N1 |
| N16 | Handoff, Windows and host checks in `TESTER-NOTES.md` | Board matches; checks listed | All attempted | Must |

## Acceptance criteria (Run 1, Draft)

Run 1 is Done when every row passes on the run branch, the host rows pass on the real host, and the Windows rows pass on Grant's PCs.

| # | Criterion | Check |
| --- | --- | --- |
| NA1 | A clean Linux machine runs the host installer and ends with core, Headscale + DERP, the speech service, fail2ban and the private CA running. They are all back after a reboot. | Host check (Grant); a Linux VM in CI where possible (A) |
| NA2 | Core binds only to the tailnet address and loopback. A request on any other interface gets no answer, and a wrong Host header gets 421. | Integration test |
| NA3 | A new PC: Agent install plus enrolment takes [N] steps or fewer. It shows online in the device list within 5 s, and its CPU/GPU/RAM/storage figures refresh every [interval]. | e2e (fake OS adapters) + Windows check |
| NA4 | A phone pairs in 6 steps or fewer (Hoard success criterion 1). | Hoard H3 tests against real core |
| NA5 | A revoked device gets 401 on every call within 5 s. No client retries a 401 or 403. | Integration test |
| NA6 | A Shared file written on one PC shows on the others within 5 s. A stale write never overwrites silently; it goes to the conflict path chosen in C12. | Three-instance e2e |
| NA7 | A pin on PC A shows on PC B within 2 s. A masked or blocked clip can never be pinned, pulled or listed with its content. Clip content reaches core only when pinned or pulled. | e2e + filter fixtures |
| NA8 | Every AI request goes through the router to the user's configured service. With core unreachable, apps hide AI unless the device is connected to Claude. | Contract test with a fake AI service |
| NA9 | The contract tests that each app's fake was built from pass against real core. | `packages/netting-api` contract suite |
| NA10 | `VOICE.md` success criteria 1–8. | V-board checks |
| NA11 | A VNC server starts only on request, stops at session end or after [idle timeout], and is viewed through noVNC over core's websockify. View only is the default. | e2e with x11vnc (as Shatter T8) |
| NA12 | Core and the Agent contact only the configured AI service, tailnet peers and DERP, and the model and package sources at install. | Egress test |
| NA13 | The desktop app shows the taskbar (apps in the agreed order, N20) and the active app's tabs in the tab bar, plus a clear "host unreachable" state. | Playwright + reference screenshots |
| NA14 | No secret is in the repo, logs, settings files, Shared, events or URLs. | Secrets scan + log tests |
| NA15 | The Shared store reports used and free space against the configured quota on about 2 TB. | Integration test |
| NA16 | Windows and Linux Agent builds install and uninstall cleanly; the Windows build uses the resedit route (no Wine). | Build check + Windows check |

## Risks

| Risk | Effect | Mitigation (Draft) |
| --- | --- | --- |
| Four apps build four different fakes (C1–C13) | Netting Run 1 has to satisfy contracts that disagree; app hookups break | N2: one contract before Jolt Run 1; contract tests shared by every fake |
| Headscale and DERP need public reachability, but core is "tailnet only" | Off-site devices can't join or relay if nothing is exposed; exposing 443 widens the attack surface | N5: separate hostname and ports for Headscale/DERP; core stays on the tailnet interface; fail2ban on the public listener |
| One host, no backups until a later phase | Disk failure loses Shared files, pins, sessions, schedules and the CA | Disk health check on the hub screen (A); backups are the first item after Run 1 (N23) |
| GPU contention: Parakeet, TTS (if any), local models, 3D | Voice latency targets missed | One GPU queue in the speech service (VOICE); N10, N12 set the budget |
| Licence: proprietary Shatter is built from the AGPL Collide shell and mounts AGPL `packages/frag` (C17) | Dual licensing works only while Grant holds every copyright | Keep agent-written code assigned to Grant; contributor agreement before outside contributions; or move shared shell parts to Apache-2.0 |
| The Agent can read the whole PC (J1) and launch apps | A stolen device token or a compromised Agent is high value | Scoped tokens, loopback-only app API with app tokens, protected folders, revoke within 5 s |
| The cloud can't test GPU, Windows, a real tailnet or a real VNC server | Bugs surface only on Grant's machines | Adapters with fakes (Collide/Shatter pattern); `TESTER-NOTES.md` host and Windows checks |
| Private CA on iOS and Android | Pairing friction; certificate errors | Hoard's guided S0 flow; the CA check in Hoard |
| Window streaming technology not chosen (N8) | Scope unknown | Kept out of Run 1 (Draft) |
| Board size (about 25 tasks with V1–V9) | Spills over several nights | N1: split Run 1a (core + Agent) and 1b (voice) |

## For Grant

- **Answer** C1–C28 (conflicts) and N1–N26 (open decisions) in `SPEC.md` §9. The Planner records each answer as a dated line in `docs/agentic-dev-plan.md` and then cuts `tickets/N01.md` onward.
- **Decide N2 first.** It changes the queue: a contract task before Jolt Run 1.
- **Provide:** the host hardware choice (N12, C19), the public hostname or DNS plan for Headscale (N5), and the Netting icon status (draft, `design/app-icons/Netting/`).

## Run setup (filled when scheduled)

- Brief: `SPEC.md`; tickets `tickets/N01.md` onward and `V1.md`–`V9.md` (not cut yet); board in `PROGRESS.md`; plan in `PLAN.md`.
- Queue rules: `docs/run-queue.md` (9:00 PM – 9:00 AM Central, no new task after 8:30 AM; park and push at a usage limit). Planner and Coder Opus 5.5, Tester and Reviewer Sonnet (A, queue rules).
- Branch: `netting/run`, cut from Grant's newest session branch; task branches `netting/N<nn>-<slug>` (A); one draft pull request into `development` at the end. Grant merges.
- Task loop: Collide SPEC "Rules of engagement" and the Shatter loop (Lydia tests first → Hrongar builds → Farengar reviews → Lydia retests; two review rounds at most; Blocked after two failed Coder cycles).
- Starting state: no code in `products/netting/` beyond `desktop/` (the prototype). Fakes from the app runs exist under each app.
- The run never edits another product's folder, except where a ticket names a contract-test file there.

## Grant: test after the run

1. Install on the host machine (NA1). Reboot, then check that the hub screen shows every service green.
2. Enrol two Windows PCs and one Linux PC (NA3): online within 5 s, with their figures.
3. Pair a phone over cellular data, not Wi-Fi (NA4): it should connect direct or through DERP.
4. Copy a file to Shared on one PC; check that it opens on the other within 5 s. Then edit it on both while one is offline (NA6).
5. Copy a fake key on one PC: it is blocked, can't be pinned, and nothing reaches the host (NA7).
6. Request a VNC session from Shatter (NA11): the server starts, View only is on, and it stops on disconnect.
7. Talk through an issues file from Hoard (NA10).
8. Revoke a PC (NA5): it loses access within 5 s.
