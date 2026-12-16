# Netting — Run 1 Starting Handoff (planning, ready for the queue)

Updated 2026-12-14 by Irileth (Planner): **Run 1a built** (NT01–NT16) and **Run 1b built** (V1–V9); see "Run 1a result" and "Run 1b result" below. Earlier: 2026-12-12 by the plan chat (Grant). Brief: `SPEC.md` (this folder). **Grant answered every conflict (C1–C28) and open decision (N1–N26) with "use defaults"** *(Grant 2026-12-12)*; the answers are in `SPEC.md` §9. **Board approved** with those answers. Queue slot: `docs/run-queue.md` item 6, unchanged *(Grant 2026-12-12: do not change the queue order)*. The run cuts `tickets/NT01.md`–`NT16.md` and `V1.md`–`V9.md`, `PLAN.md`, `PROGRESS.md`, `ISSUES.md` and `TESTER-NOTES.md` from `SPEC.md` at its start.

## Goal

Netting is the hub every other app depends on: an always-on, self-hosted private server and AI orchestrator that connects the apps and unifies the PCs *(Grant 2026-12-12)*. It is for people who want off Google, Apple and Microsoft. Everything is self-owned and the data lives only on the user's own server.

**Netting OS is the feature to nail down first** *(Grant 2026-12-12)*. `SPEC.md` fixes the contracts every app plugs into (`packages/netting-api`, §3). The apps are changed to fit them later. Grant gives feedback on the built apps first, and the Netting changes are made in those runs (`SPEC.md` §10).

**Decided (Grant 2026-12-12)**

- **Components:** Netting core (server), Netting Agent (lightweight app on each PC), access clients (desktop browser, iPad, phone through Hoard), Netting desktop app.
- **Desktop app:** a copy of the Shatter design with a Windows-style lower taskbar for the applications; the upper tab bar keeps each app's own tabs.
- **Host:** Linux on a dedicated or partly dedicated PC. A Linux VM under Windows is for testing only. A dedicated PC is the isolated setup and allows Netting hardware sales later. **The first host is the Boxx, booted into Linux.**
- **Network:** self-hosted Headscale; its built-in DERP relay on the host plus peer relays (planned; no second-location device yet); fail2ban on port 443.
- **Remote view:** VNC servers on each PC run only on request and are viewed through noVNC; the websockify bridge runs on core.
- **Agent:** Windows and Linux first, macOS later. Jobs: registration and auth, online status, CPU/GPU/RAM/storage, authorized drives and folders, app launch and window streaming, local clip capture for Jolt with the password/key filter, AI workload hosting.
- **3D on the host:** parametric modeling plus opening and manipulating mesh files only.
- **Storage:** about 2 TB at the start; backups deferred to a later phase. **On the Boxx: Ubuntu on the 500 GB drive; the two 1 TB drives mirrored (RAID 1), about 0.9 TB for Shared** (Grant 2026-12-12).
- **AI:** core does all AI processing for every app; the service is configurable per user; offline, apps show no AI actions unless connected to Claude.
- **Voice:** built into core, self-hosted only (Parakeet on the host), for talking through open issues from Hoard; no ElevenLabs or other providers.
- **Licensing:** core, Collide, Frag, Jolt AGPLv3 with dual licensing (commercial licence only from Grant); Agent, SDK and API Apache-2.0; Shatter and designengineering.ai proprietary. Enterprise is supplied on hardware as a completely private AI orchestrator that custom apps are built to use.
- **Stack:** React (as Collide), not Next.js.

**From the defaults (SPEC §9), in short:**

- **Contract:** `https://[netting-host]/api/v1` on 443, private-CA HTTPS. PC apps call only their Agent at `127.0.0.1:3800`. Pairing codes give scoped device tokens. One SSE event feed. 412 on stale writes.
- **Storage:** sessions, pins and Shared files on core; 10 versions per file; Trash 30 days.
- **Host:** Ubuntu Server 24.04 on the Boxx. Ubuntu on the 500 GB drive; the two 1 TB drives are a LUKS-encrypted mirror with Shared data at `/srv/netting`. Headscale is the only public listener, with Let's Encrypt on `[headscale-url]`.
- **Run split:** Run 1a is core, Agent, desktop app and install; Run 1b is voice.

## Run 1 scope vs later phases

| Area | Run 1a | Run 1b | Later (Run 2+) |
| --- | --- | --- | --- |
| Contract | `packages/netting-api` + `netting-client` (Apache-2.0), contract suites per app (SPEC §3.3 "Now") | — | `/v2` only for a breaking change |
| Identity | Users (admin, member), pairing, device tokens with scopes, Agent app tokens, revoke | — | SSO and multi-tenant for enterprise hardware |
| Devices | Registry from Headscale, heartbeat, figures (10 s / 60 s, 7 days), authorized roots, agent link | — | Fleet views |
| Files | Shared store, versions, Trash, uploads, quota, exports (stubbed renderers) | — | Per-file encryption (J6), backups |
| Clips | Pins, relayed listing and Pull; Agent capture + `@netting/clip-filter` | — | — |
| Sessions | Store for `shatter`, `frag` | `voice` records as Frag `.jolt` | Cross-app session views |
| AI | Router: `claude`, `openai`, `local`; per user; queue 2 | `voice.*` actions | Agent-hosted workloads |
| Voice | — | V1–V9 (`VOICE.md` as written) | More voices, languages |
| Remote | VNC on request, websockify per session, port registry + proxy | — | Window streaming; 3D apps on the host (FreeCAD, MeshLab) |
| Schedules | Burst store, occurrences, runs, ingest, rules, Netting hook script | — | Netting as the scheduler; `.ics`; CalDAV editing |
| Desktop app | Shell (Electron + browser build), taskbar, tab bar, hub D1–D8 | — | Kiosk mode for hardware |
| Install | Host installer (Ubuntu `.deb` + systemd), Agent installers (Windows offline, Linux `.deb`) | Speech model download step | macOS Agent; hardware image |
| Network | Headscale + embedded DERP, ACL tags, fail2ban jail | — | Peer relays at a second location; browser access from a customer's PC (F2) |
| Sharing | — | — | Coworker users and permissions on Shared files (F1); guest viewing (consumer) and client viewing (commercial) of shared docs and hosted exports, one model with designengineering.ai (F3) |

## Components and boundaries

**Who owns what.** "Owns" means it defines the schema and the UI. "Stores" means where the bytes live.

| Thing | Owns | Stores | Captures or creates |
| --- | --- | --- | --- |
| Shared files | Jolt (explorer, conflict window) | Core, `/srv/netting/shared/<user>/` | Any app through the Agent's Jolt calls |
| Local files | Jolt (This PC, whole PC minus protected folders, J1) | The PC | The PC's apps; other devices see only authorized roots (default none) |
| Clipboard history | Jolt | Agent (unpinned), core (pinned) | Agent capture + filter |
| .jolt format | `@netting/jolt-format` in `products/jolt/format/` | Shared store; core keeps versions | Collide, Frag, Agent, core |
| Shatter sessions | Shatter | Core session store, kind `shatter` | Shatter |
| Frag sessions | Frag | Local on the PC; Shared on core, kind `frag` | Frag, Hoard (notes, Ask), voice |
| Talk-through records | Netting core | Frag `.jolt` session on core | Voice (Run 1b) |
| Remote connections | Shatter (UI), core (broker) | Ephemeral on core | Shatter; the Agent starts the VNC server |
| Ports | Shatter creates them | Core registry and proxy | Shatter only |
| Notes | Distill | Plain `.md` in Local or Shared libraries | Distill, Hoard (Distill web build), voice Answers |
| Schedules, runs | Burst (views) | Core | Iron manifest poller, Netting hook script, systemd, Frag |
| Personal events | Burst | Radicale on the host | Burst, phone calendars |
| AI, voice | Netting core | Request log (ids only); voice records as above | Every app |
| Users, devices, tokens | Netting core (hub) | Core (hashes only) | Hub pairing |

**Process boundaries:**

- Apps never read core's database or disks directly.
- A PC app talks only to its own Agent.
- The Agent is the only Netting process on a PC, and the only thing on a PC that holds a core credential.
- Core is the only process that calls Headscale's API.
- The speech service talks only to core.

## Build order across Netting and the apps

The queue order is unchanged *(Grant 2026-12-12)*. Apps keep building against their own fakes, and their Netting changes wait for Grant's feedback.

| # | Step | Note |
| --- | --- | --- |
| 1 | Frag Run 1 | Done 2026-12-12 (`frag/run`, draft PR) |
| 2 | Jolt Run 1 (queue 3) | As approved, on its own fakes |
| 3 | Distill Run 1 (queue 4a) | As approved |
| 4 | Hoard Run 1 (queue 4) | As approved; its `packages/netting-api` draft is the starting point for Netting NT02 |
| 5 | Shatter Run 2 (queue 5) | `RUN2.md`, after Grant's feedback (S9) |
| 6 | **Netting Run 1a, then 1b** (queue 6) | This board |
| 7 | Burst Run 1 (queue 7) | Against its fake, or against real core if Run 1a is done (O11) |
| 8 | Grant's feedback on the built apps + the Netting changes per app (`SPEC.md` §10) | One change run per app, in Grant's order |
| 9 | Netting Run 2 | Window streaming, Agent AI workloads, 3D on the host, backups, peer relays, macOS Agent |

## Board (approved 2026-12-12 with the defaults)

### Run 1a: core, Agent, desktop app, install

| ID | Task | Acceptance | Depends on |
| --- | --- | --- | --- |
| NT01 | Scaffold `products/netting/core/` (Node 22 + TS), `agent/`, `app/` (React: Electron + browser build), SQLite, SPDX headers (`AGPL-3.0-only` core and app, `Apache-2.0` Agent and packages), `__netting` test hook | Health answers; Agent and app smoke tests pass | — |
| NT02 | `packages/netting-api` (OpenAPI 3.1 + zod) and `packages/netting-client` from SPEC §3–4, starting from Hoard's draft; one recorded-call contract suite per app ("Now" column) | Every suite validates against the schema; the client handles SSE resume, backoff, idempotency | NT01 |
| NT03 | Identity: users and roles, pairing codes, device tokens and scopes, revoke (Headscale node expiry) | NA4, NA5 | NT02 |
| NT04 | Device registry: Headscale API adapter, agent link (WebSocket), figures and history, authorized roots, relayed folder browsing | NA3 | NT03 |
| NT05 | Event feed: SSE topics, `Last-Event-ID` resume | Events within 1 s; a reconnect back-fills with no gap | NT02 |
| NT06 | Shared store: files by id and path, `If-Match`/412, versions (10), Trash (30 days), uploads (5 MB parts), quota, export stub | NA6, NA15 | NT03, NT05 |
| NT07 | Clips: pins (clean only), relayed listing and Pull, text pin | NA7 | NT04, NT06 |
| NT08 | Session store: kinds `shatter`, `frag`; append-only items; Hoard notes and messages | Shatter and Frag fixture sessions round-trip; the LOCAL-SHARED merge rules hold | NT06 |
| NT09 | AI router: `claude`, `openai`, `local`; per-user config and Test; queue 2; action list; no bodies in logs | NA8 | NT03 |
| NT10 | Agent (Windows, Linux): enrol, CA trust, credential store, heartbeat, figures (NVIDIA), roots, clip capture (Windows flags; X11 and Wayland) + `@netting/clip-filter`, local API `127.0.0.1:3800` with app tokens, forwarding to core | NA3, NA7 | NT03, NT04 |
| NT11 | Remote: VNC on request through the agent link (UltraVNC, x11vnc, wayvnc adapters), websockify per session with tickets, 30 min idle stop, View only/Control; port registry, health probes, `*.ports` proxy | NA11 | NT10 |
| NT12 | Schedule store: run agents, schedules, occurrences, runs, logs, `run-events`, conflict rules (Burst B09 module), Netting hook script, Radicale behind `/dav/` | Burst A14 contract test passes against core | NT05 |
| NT13 | Desktop app: shell, taskbar (order Netting … Burst), tab bar, hub D1–D8, unreachable state | NA13 | NT03, NT04 |
| NT14 | Install: host installer (Ubuntu 24.04 `.deb` + systemd units, CA, Headscale config and ACL, fail2ban jail, loopback first-run page D5); Agent installers (Windows offline via resedit, Linux `.deb`); written guide = SPEC §7 | NA1, NA16 | NT10, NT13 |
| NT15 | Security suite: bind addresses, 421, 401 never retried, brute-force delay, body caps, egress allowlist, never-sync list (one test each), secrets scan | NA2, NA12, NA14 | NT06, NT10 |
| NT16 | Handoff for 1a; host, Windows and Linux checks in `TESTER-NOTES.md` | The board matches; checks listed | All attempted |

**Must:** NT01–NT07, NT09, NT10, NT13–NT16. **Stretch:** NT08, NT11, NT12 (they move to the start of Run 1b if they don't finish).

### Run 1b: voice

V1–V9 from `VOICE.md`, unchanged, with endpoints under `/api/v1` (SPEC §2.7). They depend on NT05, NT06, NT08 and NT09. Then a short handoff for 1b.

## Acceptance criteria (Run 1)

| # | Criterion | Check |
| --- | --- | --- |
| NA1 | The SPEC §7.1 install on the Boxx ends with core, Headscale + DERP, speech, CalDAV, fail2ban and the CA running, and all of them are back after a reboot | Host check (Grant); installer test in a Linux VM |
| NA2 | Core answers only on the tailnet IP and loopback; another interface gets no answer; a wrong Host header gets 421 | Integration |
| NA3 | A new PC joins with the SPEC §7.2 steps, shows online within 5 s, and its figures refresh every 10 s while watched | e2e (fake OS) + Windows check |
| NA4 | A phone pairs in 6 steps or fewer (Hoard criterion 1) | Hoard H3 suite against core |
| NA5 | A revoked device gets 401 everywhere within 5 s, and its agent link closes; no client retries 401 or 403 | Integration |
| NA6 | A Shared write on one PC shows on the others within 5 s; a stale write gets 412, and both conflict paths keep every version | Three-instance e2e |
| NA7 | A pin on PC A shows on PC B within 2 s; non-clean clips can't be pinned, pulled or listed with content; unpinned content never stored on core | e2e + filter fixtures |
| NA8 | AI goes only to the user's configured service through the router; logs hold no bodies; with core unreachable, apps hide AI unless the Claude Code CLI is signed in | Contract test with a fake service |
| NA9 | Every app's "Now" contract suite passes against core | `packages/netting-api` suites |
| NA10 | `VOICE.md` success criteria 1–8 (Run 1b) | V checks |
| NA11 | VNC starts only on request, stops on disconnect or after 30 min idle, and is viewed through noVNC over core's websockify; View only is the default; Control only for the owner or an admin | e2e with x11vnc |
| NA12 | Core and the Agent contact only: the configured AI service, tailnet peers and DERP, Let's Encrypt, and package and model sources at install | Egress test |
| NA13 | The desktop app shows the taskbar in the agreed order and the active app's tabs, and a clear unreachable state | Playwright + reference screenshots |
| NA14 | No secret is in the repo, logs, settings, Shared, events or URLs | Secrets scan + log tests |
| NA15 | Used, free and per-user quota on the mirror are reported, and a degraded mirror (one drive dropped) shows red on the Services tab | Integration |
| NA16 | The Windows and Linux Agent builds install and uninstall cleanly; Windows by the resedit route (no Wine) | Build + Windows check |

## Risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Apps keep their own fakes until their change runs | Several contracts live side by side for a while | `SPEC.md` §3.3 maps each one; each change run replaces its fake with the app's "Now" suite |
| Port forwards and a public DNS name are needed for off-site use | No off-site join or DERP without them | Only Headscale is public; core stays on the tailnet; fail2ban on 443 |
| One host, no backups until Run 2 | A disk failure loses Shared files, pins, sessions and the CA | Disk health on the Services tab; backups are the first Run 2 item (N23) |
| The Boxx is partly dedicated (dual boot) | Booting Windows takes Netting offline | Linux is the default boot; power-on after power loss; the hub records downtime (A) |
| GPU shared by voice, a local model and later 3D | Voice latency targets missed | One GPU queue; speech has priority |
| Licence mixing (proprietary Shatter on the AGPL shell) | Dual licensing holds only while Grant owns every copyright | All agent work assigned to Grant; CLA before outside contributions |
| The Agent can read the whole PC and run VNC | A stolen token is high value | Scoped tokens, loopback app tokens, authorized roots default none, VNC off until allowed, revoke in 5 s |
| The cloud can't test GPU, Windows, a real tailnet or the Boxx | Bugs show only on Grant's machines | Adapters with fakes; `TESTER-NOTES.md` checks |
| Board size (16 + 9) | Two or more nights | Run 1a and 1b; stretch tasks roll over |

## For Grant

- **Have ready before the host check:** a dynamic-DNS name for `[headscale-url]` *(Grant 2026-12-12)*; a router per `SPEC.md` §7.0 (today the Nest Wifi Pro, option A; recommended B, an OPNsense appliance); the two forwards (443/TCP, 3478/UDP); a public WAN IPv4 (no CGNAT); and the Boxx's drives cleared for Linux (`SPEC.md` §7.1).
- **Netting icon:** still Draft (`design/app-icons/Netting/`); the run uses it as is.
- **After your feedback on the built apps:** the Planner adds the `SPEC.md` §10 changes to each app's next run, with your feedback first.

## Run 1a result (2026-12-14, NT16)

- **Board:** NT01–NT15 Done, NT16 this handoff; Must and Stretch (NT08, NT11, NT12) all built. Every task: Lydia's tests first → Hrongar's build → Farengar's review (NT05, NT06, NT08, NT10, NT11, NT12, NT14, NT15 took 2 rounds) → Lydia's retest; squash-merged into `netting/run`. Details per task in `PROGRESS.md`, `reports/`, `reviews/`.
- **Tests:** 1267 passing + 16 `it.todo` (later-task placeholders), `pnpm build` green in `products/netting/`. One unnamed flake seen once (ISSUES 32).
- **PRs:** #21 (merged, to NT10), #22 (draft, NT08 onward).
- **Session 1 timeline:** started 5:27 AM Central; parked at the 5-hour usage limit about 6:10 AM; worker restart; resumed about 9:00 AM (Grant: daytime run approved today); NT08, NT11, NT12, NT14, NT15, NT16 finished in the daytime run.
- **Acceptance (NA1–NA16):** all cloud-testable parts pass against fakes; the real-hardware checks are in `TESTER-NOTES.md` (each mapped to NA#). **NA1 precondition:** the host `.deb` does not yet ship the core and speech programs or core's `--bind`/`--data-dir` flags — first item of the next run.
- **Not in 1a:** Run 1b voice V1–V9 (starts next, `VOICE.md`), Electron packaging (not installed in the cloud), real Windows build via resedit (spec only), D2 launcher, D5 first-run UI in the app, D7 conflict window.

### Next run (Planner, Draft (not yet approved by Grant))

1. Ship core and speech in the host `.deb` with `--bind`/`--data-dir` (NA1 precondition).
2. Run 1b V1–V9.
3. Follow-ups from the reviews (`TESTER-NOTES.md` "Known follow-ups", ISSUES rows marked Open).

## Run 1b result (2026-12-14, V9)

- **Board:** V1–V8 Done, V9 this handoff. Every task: Lydia's tests first → Hrongar's build → Farengar's review (V2–V7 took 2 rounds; V1 and V8 PASS in 1 and 2) → Lydia's retest; squash-merged into `netting/run`. Details in `PROGRESS.md`, `reports/V*-build.md`, `reviews/V*-review-*.md`.
- **What exists:** Python speech service `speech/` (loopback only; Parakeet, Silero, Kokoro, Pipecat behind adapters with fakes; one GPU queue with TTS first, aging and cancel tokens; ffmpeg with a protocol whitelist and caps; model download with fail-closed checksums); core voice in `core/src/voice/` (status proxy, transcription jobs + `transcript.done`, issue extraction + Answers writer, live sessions relay, talk-through agent with explicit-yes writes, Frag `.jolt` records and resume after a dropped call or restart); Hoard contract `docs/VOICE-CLIENT.md` + voice schemas in `@netting/api` + scripted client.
- **Tests:** 1806 Vitest + 16 `it.todo`, 283 pytest (`pnpm test:speech`, venv `~/.venvs/netting-speech`), build green. No flakes in three runs after the events-test hardening.
- **Acceptance NA10 (`VOICE.md` criteria 1–8):** met against fakes and fake clocks in the cloud; real-model, GPU, WebRTC and phone checks are in `TESTER-NOTES.md` "Run 1b (voice)".
- **Before the host check:** real model checksums (ISSUES 43 placeholders), the speech service's `ai`-scope token issued at host setup (install step to add), and the NA1 `.deb` precondition (core and speech programs in the package).

## Grant's answers (2026-12-14, ElevenLabs voice Q&A call)

- **Run 1a (A) set:** still open. Grant flagged the 15 s event-stream heartbeat and the occurrence caps (62 days / 5000 items) and then skipped both for now; the rest of the set was not yet approved.
- **VNC login (NT11):** keep the default: the one-time VNC password goes once to the requesting client and is never logged.
- **Next run:** approved: first ship core and speech in the host `.deb` with `--bind` / `--data-dir`, then Run 1b V1–V9 and the review follow-ups. Also NT17 (Hoard contract review, Grant 2026-12-14).
- **Host-check prep:** none done yet. Router: Grant will use the recommended option B (an OPNsense appliance, `SPEC.md` §7.0).

## Run setup (filled when the queue starts it)

- **Parked 2026-12-14 (session 1; superseded — resumed ~9:00 AM, Run 1a finished, see "Run 1a result")** at the 5-hour usage limit (Opus coders stopped about 6:10 AM Central); this close-out ran at about 9:00 AM after a worker restart, so no task work after 7:00 AM. **On `netting/run`:** NT01–NT07, NT09, NT13 (748 tests, build green). **Review passed, waiting for the squash:** NT10, NT14, NT15 (their branches). **Open:** NT08 (r2 tests in, fix not started), NT11 and NT12 (tests in, partial WIP builds, unreviewed), NT16, then Run 1b V1–V9. **Resume:** squash NT10, NT14, NT15 into `netting/run` (conflicts only in `ISSUES.md`/`TEST-CONTRACT.md`: keep both, renumber), then NT08 r2, NT11, NT12, NT16. Two local stashes on the old container (an aborted NT04 squash, an unfinished NT10 squash) hold nothing that isn't on the branches.
- **Started 2026-12-14 11:27Z (Monday 5:27 AM Central)** by Irileth (Planner), session "Netting core Run 1 — session 1", tonight in parallel with Distill and Hoard (Grant 2026-12-13); park by 7:00 AM Central. `netting/run` cut from `claude/wizardly-mccarthy-8aivw6` (5b28856) with `distill/run`, `hoard/run`, `burst/run` merged in. Tickets, `PLAN.md`, `PROGRESS.md`, `ISSUES.md`, `TESTER-NOTES.md` cut at the start.

- Brief: `SPEC.md`; tickets cut at the start; board in `PROGRESS.md`; plan in `PLAN.md`.
- Queue rules (`docs/run-queue.md`): 9:00 PM – 9:00 AM Central, no new task after 8:30 AM, park and push at a usage limit. Planner and Coder Opus 5.5, Tester and Reviewer Sonnet.
- Branch: `netting/run`, cut from Grant's newest session branch (this one or newer). Task branches `netting/NT<nn>-<slug>` and `netting/V<n>-<slug>`. One draft pull request into `development` at the end of 1a and of 1b. Grant merges.
- Task loop: Lydia tests first → Hrongar builds → Farengar reviews (two rounds at most) → Lydia retests; Blocked after two failed Coder cycles.
- The run never edits another product's folder; contract suites for the apps live in `packages/netting-api/`.
- Starting state: `products/netting/` holds `README.md`, `VOICE.md`, this file, `SPEC.md` and the `desktop/` prototype; no Netting code.

### For Grant — Run 1a (A) defaults used (Grant 2026-12-13: use the defaults for now; details in `ISSUES.md`)

- SQLite is Node's built-in `node:sqlite`; HTTP is Fastify 5; one pnpm workspace in `products/netting/` (ISSUES 1, 2).
- `packages/netting-api` and `packages/netting-client` at the repo root, started from Hoard's draft; Hoard keeps its own copy until its Netting change run (3).
- Electron is not installed or launched in the cloud; Electron build is a Windows check (4).
- Egress is default-deny: only the Claude and OpenAI API hosts, and a `local` AI service only on loopback or the tailnet (NT15, Planner).
- Copied third-party code keeps its own licence header (the Jolt clip filter stays Apache-2.0 inside core) (17).
- Event backlog keeps the newest 1000 events; heartbeat 15 s; `Last-Event-ID` above the newest means "from now" (15).
- Uploaded HTML/SVG and other active types are downloaded as attachments, never shown inline; uploads expire after 24 h; 20 open uploads per user (19–21).
- Windows folder roots are normalised on the Agent as `/c/Users/…` before core checks them (18).
- Desktop app: no separate launcher (D2); D5 first-run, D7 conflict window not built yet; D8 This PC and Remote are placeholders (13, 14).
- The host `.deb` doesn't yet ship the core and speech programs; NT16 makes that a precondition of the NA1 host check.
- NT08: append-only violations are 409 `append_only`; items 64 KiB, session body 5 MB; no inline images (images go through `/files`) (31).
- NT11: the one-time VNC password is returned once to the requesting client (`vncPassword` in `POST /remote/sessions`), never logged or stored in plain; all remote and port targets are tailnet-only (37–40). Alternative: core does the VNC login itself.
- V7: `summary.md` is built deterministically; a new AI action `voice.summary` is Draft (not yet approved by Grant) (ISSUES 54). A dropped call's audio is kept as a second asset (`audio-2.opus`) (A).
- V6: deferred issues are written only in the final Answers write (A); the agent writes only after an explicit yes.
- V5: an issue's short `label` is the file's own id (Q3, O2, N12, #4) when present, else "Issue N"; the full text is `question` (Planner A, reviewer's suggestion).
- V4: the speech service calls core's AI router with its own `ai`-scope device token, created at host setup (install step to add, A); real WebRTC (Pipecat SmallWebRTC) is a host check.
- V3: the one fixed voice is Kokoro "af_heart" (A).
- NT12: core reuses Burst's own occurrence and conflict modules read-only by relative path; occurrence queries are capped at 62 days and 5000 items (33–36).

## Grant: test after the run

1. SPEC §7.1 on the Boxx. Reboot; the hub's Services tab is all green (NA1).
2. Enrol two Windows PCs and one Linux PC (NA3).
3. Pair a phone over cellular data (NA4); it should show direct or relayed.
4. Shared file round trip between PCs; edit the same file on both, one offline (NA6).
5. Copy a fake key on a PC: it is blocked, can't be pinned, and nothing reaches the host (NA7).
6. Set your AI service in the hub and use Test (NA8).
7. Request VNC to a PC: View only first, then Control; it stops after you disconnect (NA11).
8. Revoke a PC: it loses access within 5 s (NA5).
9. Run 1b: talk through an issues file from Hoard (NA10).

## Run 2 (Netting core Run 2, `RUN2.md`)

- **Started 2026-12-15 12:41Z (Tuesday 6:41 AM Central)** by Irileth (Planner), resumed from the nightly queue. Merged `origin/development` and `origin/claude/irileth-netting-host-install` into `netting/run` (HANDOFF.md conflict: both sides kept). Window: no new task after 8:30 AM Central, close-out by 9:00 AM. Board order NR1, NR2, NR3, NR4, NT17, NR5, NR6, NR7.

## Run 2 result (2026-12-15, NR7)

- **Board:** NR1, NR2, NR3, NR4 (+ NR4b guide aligned with NR2), NR5, NR6 Done; NR7 this handoff. **NT17 parked**: its ticket changes `packages/netting-api` at the repo root, and this run may edit only `products/netting/` (RUN2 run rules); waits for Grant. Every task: Lydia's tests first → Hrongar builds → Farengar reviews (two rounds at most) → Lydia retests; squash-merged into `netting/run`. Details in `PROGRESS.md`, `reports/NR*-build.md`, `reviews/NR*-review-*.md`.
- **What exists now:** one host `.deb` that ships the bundled core (Node 22.13+) and the speech service (venv built by postinst at `/opt/netting/speech`), units in order headscale → key → core → speech → radicale, `core.env` written only for a tailnet IP, nothing on a wildcard address; the speech service's `ai` token issued at first-run (`POST /setup/complete`, loopback only) into `/var/lib/netting/speech-ai.token`, speech starts once it exists (`netting-speech.path`); model downloads refuse a placeholder hash before any request; systemd hardening (exposure core 6.0 → 1.6, speech 8.3 → 1.6, Radicale 8.3 → 1.4); Headscale ACL owner from the guide's admin user; fail2ban on the journal with your LAN subnet ignored; one install guide `install/GUIDE.md` (14 steps, a Check after each); the NR6 core and speech follow-ups.
- **Tests:** 2063 Vitest + 16 todo, 359 pytest, build green.
- **Planner actions to note (all in `ISSUES.md`):** test changes approved and logged (56–59, 63–66); the Planner set the silero hash back to `[placeholder]` (NR3 r2), fixed the setup `curl` port (NR4 r2) and ported NR5's guide steps into the NR4 guide (NR5 squash, reviewed).
- **Not verified anywhere yet:** a real install. Everything ran against fakes in the cloud; the host checks are in `TESTER-NOTES.md` "Run 2 NR1–NR5 host check".

## For Grant: install day

**Blockers before NA1 can pass (decide first):**
1. **No first admin user.** Nothing in production creates it, so `POST /setup/complete` answers 409, no speech token is written and the speech service never starts. The guide (Step 12) says to stop there. Proposed next task (A): a first-run-only, loopback-only "create admin" step on `/setup`.
2. **Core has no TLS** (ISSUES 61): it serves plain HTTP on 443, also on the tailnet address. First-run works over the SSH tunnel; the hub over the tailnet is unencrypted HTTP until TLS from the Netting CA is wired.
3. **Model hashes:** five are `[placeholder]` (Silero VAD, Parakeet TDT 0.6B v3, Kokoro-82M model/config/voices; ISSUES 43), so the speech model install stops before downloading until they are pinned. Pin them on the Boxx (`sha256sum`, `TESTER-NOTES.md`) or send them.

**Have ready:**
- A USB stick (8 GB or more, A) with Ubuntu Server 24.04 LTS; a monitor, keyboard and Ethernet cable for the host; paper for the two LUKS recovery passphrases (system disk and data mirror), kept offline.
- Router admin access (Google Home app for the Nest Wifi Pro): DHCP reservation for `[lan-ip]`, forward 443/TCP and 3478/UDP, UPnP off; your public WAN IP to compare for CGNAT.
- Cloudflare: an API token limited to your one zone with DNS Edit **and** Zone Read (stored only on the host for `ddclient`); the A record for `[headscale-url]` grey-cloud (DNS only), no AAAA, CAA allowing letsencrypt.org.
- A dev PC (Linux, macOS or WSL) with Node 22.13+ and pnpm 10 to build the `.deb` (Step 8.2), and `scp`/`ssh` to the host.
- Headscale 0.23+ release `.deb`; a name for `[tailnet-domain]` (`<name>.internal`); a Headscale admin user name.
- Your LAN subnet (`[lan-subnet]`) for fail2ban.

**Watch on the day (host checks):** Headscale's first start with the placeholder ACL owner (Step 8.7); `/dev/nvidia-uvm` present after reboot and a CUDA call in `netting-speech`; `headscale policy check` accepts the `name@` owner; fail2ban matches journal lines; `systemd-analyze security` scores match.

**Decisions waiting (defaults used, A):** TLS now or later; first-admin task; nodejs (>= 22.13) from NodeSource; build the `.deb` on a dev PC vs a prebuilt download; Nest Wifi Pro first vs OPNsense (your 2026-12-14 answer named OPNsense; the guide follows RUN2 and leads with the Nest); NT17 scope (`packages/netting-api`); speech `Wants=` core retries when tailscale is down; NR5's extra Draft hardening keys; per-run (A) values (4 GiB model cap, token path, port 3800, `/setup/complete`, admin-user and LAN-subnet files, `name@`, NR6 timeouts and caps).

- **Ended 2026-12-15 ~8:10 AM Central** (Irileth); NR7 review r1 text fixes applied. Draft PR #22 updated; sprint summary posted on issue #2. Next nightly wake (9:02 PM Central) resumes here: if Grant has answered, the first-admin task and TLS; otherwise Shatter Run 2 is next in the queue (`docs/run-queue.md`).

## Grant's answer (2026-12-15, after Run 2)

- **Build admin and TLS** before the Boxx install: NR8 (first admin user at first-run) and NR9 (core TLS from the Netting CA), added to `RUN2.md`; tickets `tickets/NR8.md`, `tickets/NR9.md`. They run at the next nightly wake (9:02 PM Central), before Shatter Run 2. The other For Grant questions are still open.
- **Node.js:** require 22.13 or later from NodeSource (Grant 2026-12-15): already in the package and guide Step 8.1.
- **Model hashes:** pinned on the Boxx on install day (Grant 2026-12-15): guide Step 11; the Planner pins them in `install.py` and the package is rebuilt.

## Run 2b (NR8–NR10, `RUN2.md` "Added 2026-12-15")

- **Started 2026-12-16 07:02Z (Wednesday 1:02 AM Central)** by Irileth (Planner), from the run queue (Shatter Run 2 done; Netting NR8–NR10 next, then Jolt Run 2). Merged `origin/development` (PR #22 merged), `origin/claude/epic-ride-cccqra` (decision-log conflict: both sides kept) and `origin/claude/wizardly-mccarthy-8aivw6` into `netting/run`. New draft PR for NR8–NR10. No new task after 8:30 AM Central, close-out by 9:00 AM.

## Run 2b result (2026-12-16, NR10)

- **Board:** NR8 and NR9 Done, NR10 this handoff. Lydia's tests first → Hrongar builds → Farengar reviews (both PASS in round 1) → Lydia retests; squash-merged into `netting/run`. Details in `PROGRESS.md`, `reports/NR8-build.md`, `reports/NR9-build.md`, `reviews/NR8-review-r1.md`, `reviews/NR9-review-r1.md`.
- **NR8 first admin (install-day blocker 1, resolved in code):** during first-run, on the host only (loopback socket), the `/setup` page creates the one admin and shows a one-time pairing code (10 min, hashed, never logged); pair your PC with it, then Finish writes the speech token and `setup-done`. "New code" reissues a code until Finish. Planner (A): no passwords, because Netting signs in by pairing code → device token (NT03).
- **NR9 core TLS (install-day blocker 2, resolved in code):** core's private CA (from the `ca.key` credential, never written or logged) issues a 90-day host certificate for the tailnet name, tailnet IP, 127.0.0.1 and localhost, renewed automatically without a restart; the 443 addresses serve HTTPS only; 127.0.0.1:3800 stays plain HTTP on loopback for the speech service; `GET /ca.crt` serves the root. The guide is back to `https://`, with one expected certificate warning until your PC trusts the root. Verified with `openssl verify -x509_strict`; ISSUES 61 resolved.
- **Tests:** 2135 Vitest + 16 todo, 359 pytest, build green. Nothing run on real hardware; host checks in `TESTER-NOTES.md` "Run 2b NR8 host check" and "Run 2b NR9 host check".
- **Planner decisions (A, Grant to review in PR #27):** pairing-code admin instead of a password (ISSUES 68–69); `POST /setup/admin/code` reissue route (Draft: until Finish any local process can reissue a code); `localhost` in the certificate; `NETTING_TLS_HOSTNAME` from `tailscale status --json` (ISSUES 70); core needs the tailnet name to start (same rule as the tailnet IP).
- **Follow-ups (not blocking):** no connection timeouts on the TLS listeners; no mode check on `ca.key`; no chmod on the root-cert directory under the data dir; leaf CN can exceed 64 characters; without the tailnet name core does not start, so 127.0.0.1:3800 and speech are down too (NR9-d, same rule as the tailnet IP).

## For Grant: install day (updated after Run 2b)

- **Blockers left:** only the five model hashes, pinned on the Boxx on install day (guide Step 11, your 2026-12-15 decision). First admin and TLS are now built.
- **Host checks to run on the day:** `TESTER-NOTES.md` "Run 2 NR1–NR5 host check" and "Run 2b NR8 host check", "Run 2b NR9 host check".
- **Still open:** `.deb` built on a dev PC vs a prebuilt download; Nest Wifi Pro first vs OPNsense; NT17 scope (`packages/netting-api`); NR5's extra Draft hardening; speech retries when tailscale is down; keep `/setup/admin/code`; connection timeouts on the TLS listeners now or later; the NR9 (A) choices in `reports/NR9-build.md`.
- **Ended 2026-12-16 ~1:50 AM Central** (Irileth). Next in the run queue: Jolt Run 2, then the queue pauses (Grant 2026-12-15).
