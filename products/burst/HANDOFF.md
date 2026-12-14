# Burst — Run 1 Handoff

Updated 2026-12-14 by Irileth (Planner): **Run 1 started 09:51Z** on `burst/run`; run files `PLAN.md`, `PROGRESS.md`, `ISSUES.md`, `TESTER-NOTES.md`, `tickets/B01–B12` created. Earlier: updated 2026-12-12 by the plan chat (Grant). **Nothing built yet. O1–O14 answered with the recommended defaults (Grant 2026-12-12), with the icon and the mauve-gray `#8F8793` (O13) sent. Board approved; ready for the run queue (item 7).** Proposed home `products/burst/` in `project_iron`; spec in `SPEC.md` (this folder). Board B01 to B12 Not started. Nothing blocked.

## Run 1 session 1 — stop note (Irileth, Planner)

Session 2026-12-14 09:51Z – 11:25Z (Mon 3:51 – 5:25 AM Central), in parallel with Distill and Hoard (tonight only). Branch `burst/run`; draft pull request #19 `burst/run` → `development` (Grant merges). Loop per task: Lydia (Tester, Sonnet) wrote the tests first → Hrongar (Coder, Opus 5.5) built → Farengar (Reviewer, Sonnet) reviewed → Lydia retested; one branch per task, squash-merged by the Planner. Board and numbers in `PROGRESS.md`; every review in `reviews/`, every build and retest report in `reports/`.

**Result: the whole board B01–B12 is Done** (Must B01–B08, B12; Stretch B09–B11). After the board, the Planner added **B13** (`Draft (not yet approved by Grant):` polish made only of defects logged by this run's reviews and retests); it went through the same loop and is Done. The session then stopped starting tasks: everything left needs Grant's answers (below), and no further board task exists.

Last full run on `burst/run` itself (after the B13 merge, Planner check): Vitest 297/297, browser e2e 76/76, Electron e2e 6/6, lint and build clean, no dev token in the build output, 0 outbound calls in the Electron run. A11: Week with 500 runs renders in 332–521 ms; Month steps mean 143–169 ms. A12: browser and Electron network checks pass. A13: no `pnpm ref` harness yet; `pnpm shots` screenshots in `reports/B12/` and an eye review (ISSUES 23).

**Acceptance (SPEC) on the run branch against the fake Netting server:** A1–A9 pass, A10 (CalDAV layer) pass against the fake's CalDAV (no Radicale here, ISSUES 6), A11 pass, A12 pass (Linux; Windows firewall check in `TESTER-NOTES.md`), A13 partial (no reference harness), A14 pass (contract tests). Windows rows wait for Grant's PC.

### For Grant (all (A) defaults stay in use until you answer; Grant 2026-12-13)
1. **Try it on Windows 11:** `TESTER-NOTES.md` "Windows 11 checks for Grant" (start, Week times, lanes, run detail buttons, restart restores settings, Calendars toggle, live updates, GitHub links open in the browser, no outbound calls in a firewall log, the `file:` check on a packaged build).
2. **Conflict rules (O7 details):** account window 5 h with a 180 run-minute budget, "heavy" = Iron and Claude Code runs, business-hours info also on Frag and Netting runs (ISSUES 21); `Event.busy` for "personal event marked busy" (ISSUES 9).
3. **Hook script (O3):** Claude Code's Stop fires after every turn, so a run ends at the first turn (A). Use SessionEnd for the end instead? (B11 report, `hooks/README.md`)
4. **Libraries (SPEC said `cron-parser` + `rrule`, `tsdav`, `ws`):** the run wrote small in-house versions instead (cron/RRULE over `Intl`, CalDAV REPORT + iCalendar parser, WebSocket in the fake), so no new dependency was added (ISSUES 11, 20; B08 report). Approve, or ask for the libraries.
5. **Views:** predicted planned/missed blocks for schedules with no run (ISSUES 12); viewer zone fixed to Central until a setting exists; Local hides predicted blocks (ISSUES 17); Week → Day date rule, Month counts grey days (ISSUES 16); no personal events in Month (ISSUES 20); "this device" default = first device Netting lists (ISSUES 17).
6. **Contract additions (Draft):** integration calls `POST /api/integrations/{jolt,shatter,distill}/…` (ISSUES 4), `x-netting-now` clock header and live `hello` (ISSUES 18), Send to Distill body and "Open full log" as a large tail (ISSUES 14). Netting core needs the same.
7. **Fonts:** Geist is not loaded (the design system pulls it from Google Fonts); ship local font files? (ISSUES 7)
8. **Review overrule:** the fixture's GitHub links point at this public repository, as SPEC asks (ISSUES 10).
9. **Planner-approved test changes** (each logged): B05 counts runs + predicted occurrences (ISSUES 13) and an unused variable (15); B08 a bad `ts` in the spec (19); B12 an unused import (24); B13 moves the Electron e2e fake into the test fixture (25).
11. **B13 follow-ups:** sticky lane headers, initials on narrow blocks (ISSUES 25). Approve B13 itself (a Planner-added Draft ticket).
10. **Still to do for Burst:** a `pnpm ref` harness with agreed reference shots (ISSUES 23); the prototype's Week planner/Action list/Year boards are beyond SPEC's views (ISSUES 5); real Netting core endpoints, ingestion adapters, Radicale, port `[burst-port]` (O11).


### Grant's answers (2026-12-14, ElevenLabs voice Q&A call)

- **B13:** approved. **B13 follow-ups** (sticky lane headers, initials on narrow blocks): leave unbuilt.
- **Port (O11):** Grant: "use the next port" after Shatter's 3600. The voice agent offered 3700 and Grant agreed, but **3700 is Frag's host port** (Frag D15) and 3800/3810 are the Jolt Agent and core placeholders. Not recorded as a number; open for Grant to confirm the next free port.
- **Conflict rules (O7, ISSUES 9, 21):** approved as built (5 h window, 180 run-minutes, heavy = Iron and Claude Code runs, business-hours info on Frag and Netting runs). **Hook:** end a run on **SessionEnd**, not Stop (next-run ticket B14).
- **Libraries:** the in-house cron/RRULE, CalDAV and WebSocket versions are approved. **Fonts:** ship local Geist font files (next-run ticket B15).
- **Views, contract drafts, GitHub links and the Planner-approved test changes (ISSUES 4, 10, 12–20, 22, 24):** approved as a set.
- **Still open:** the exact port; `pnpm ref` harness (ISSUES 23); prototype boards beyond SPEC (ISSUES 5).

### Board (approved 2026-12-12; status after Run 1 session 1)

Run 1 = **view-only** Burst against a Netting API contract + fake Netting server (SPEC "Run 1 scope vs later"). B01–B08 are must-haves; B09–B10 are stretch; B12 always runs last.

| ID | Task | Acceptance (SPEC) | Depends on | Status |
| --- | --- | --- | --- | --- |
| B01 | Scaffold `products/burst/app` from the Collide shell: rename, Burst icon (draft), mauve-gray accent, Local/Shared | A1 | — | Done 2026-12-14 |
| B02 | API contract: zod types for Device, Agent, Schedule, Run, RunEvent, OutputRef, Conflict; fake Netting server with fixture week (all 4 agent kinds, a DST change, one overlap per conflict rule) | A14 | B01 | Done 2026-12-14 |
| B03 | Occurrence expansion (cron + RRULE + tz) and missed/parked rules, unit-tested on a fake clock | A2, A6 | B02 | Done 2026-12-14 |
| B04 | Week view: hour grid, now-line, block states, side-by-side overlap | A2 | B03 | Done 2026-12-14 |
| B05 | Day and Month views; Lanes by agent and by device | A2, A3 | B04 | Done 2026-12-14 |
| B06 | Left sidebar: mini month, filters (kind, agent, device, status, Conflicts), Local/Shared; saved in `settings.json` | A4 | B04 | Done 2026-12-14 |
| B07 | Run detail panel: times, schedule in words, next 5, log tail, outputs (Jolt), Open in Shatter, Send to Distill, GitHub links | A7, A8 | B04 | Done 2026-12-14 |
| B08 | Live status over `WS /api/live` with back-fill on reconnect | A5 | B02, B04 | Done 2026-12-14 |
| B09 | Conflict rules engine (shared module, for Netting core later) + badges + Conflicts list | A9 | B03, B06 | Done 2026-12-14 |
| B10 | Personal events layer from CalDAV (read-only), only if O4 = a | A10 | B04 | Done 2026-12-14 |
| B11 | Claude Code hook script (SessionStart/Stop → Netting Agent → `POST /api/run-events`), tested against the fake server, only if O3 says so | contract test | B02 | Done 2026-12-14 |
| B12 | Handoff: this file, perf check (A11), network check (A12), screenshot diff (A13), Windows checks in `TESTER-NOTES.md` | A11–A13 | All attempted | Done 2026-12-14 |

### For Grant before Run 1 (done 2026-12-12)

- **Answer O1–O14** (below). The Planner turns the answers into dated lines in `docs/agentic-dev-plan.md` and cuts `tickets/B01.md` onward.
- **Provide:** the Burst icon files and the mauve-gray hex (the tokens you mentioned did not arrive in this chat, O13); the Burst prototype from the prototype chat (the build reference, as for Jolt, Hoard and Distill).
- **Not in Burst Run 1 (Netting core work):** the real ingestion adapters (Iron manifest + GitHub poller, systemd timers, Frag events), real endpoints, retention, Radicale setup on the Netting host.

### Open decisions for Grant (O1–O14)

| # | Decision | Options | Recommendation (Draft) |
| --- | --- | --- | --- |
| O1 | Run 1: view-only, or also create and edit schedules? | a) view-only · b) view + pause/resume · c) full create/edit | **a** |
| O2 | Where Project Iron's cloud agent schedules and results come from (cloud sessions can't reach Netting) | a) checked-in `agents/schedule.yaml` + Netting polls the public repo (issue #2, pushes, PRs) · b) Grant enters them by hand in Burst · c) Netting becomes the scheduler and starts the runs itself (later) | **a** now, **c** as the long-term goal |
| O3 | Which Claude Code sessions on the PCs count as runs? | a) every session (hooks on all projects) · b) only scheduled/headless (`claude -p`) runs · c) only projects that opt in | **c**, with Project Iron opted in |
| O4 | Do personal events live alongside agent runs, and where? | a) CalDAV (Radicale) on Netting · b) Netting-only store · c) none in Run 1 | **a**, read-only in Burst for Run 1 |
| O5 | Publish agent schedules to phone calendars? | a) no · b) read-only `.ics` feed from Netting · c) write runs into CalDAV | **a** for Run 1, **b** later |
| O6 | Time zone and week start | e.g. America/Chicago, Monday start; cloud runs converted from UTC | America/Chicago, Monday (A) |
| O7 | Conflict rules and limits | Which of the 5 rules in SPEC count; concurrency per device; usage budget per Claude account window; business hours | All 5; 1 heavy run per device; 75 % per account window; business hours [Grant] |
| O8 | Hoard notifications (failed, missed, conflict): which events, and how? Web Push goes through Apple's and Google's push services | a) none (Hoard opens to failures since last open) · b) self-hosted ntfy · c) Web Push via Apple/Google (payload encrypted, metadata leaves) | **a** for now; decide **b** vs **c** before the Hoard notify run |
| O9 | What Local vs Shared means for a run | a) Local = kept on that device's Netting Agent until shared · b) everything Shared, Local = filter "this device" | **b** for agent runs; Frag keeps its own Local default |
| O10 | Run summaries into Distill | a) a button per run · b) automatic daily "Agent log" note · c) both | **a** in Run 1 |
| O11 | Netting core in Run 1: real or fake? And its port | fake server + contract (Hoard's choice) · real core if ready; port [ ] (Collide 3500, Shatter 3600) | Fake server; port to be set by Grant |
| O12 | Run history and log retention, and where logs live | e.g. 90 days of runs, 30 days of full logs, on Netting (not Jolt); outputs stay in Jolt until deleted | 90 / 30 days on Netting (A) |
| O13 | Icon and accent | Mauve-gray hex; icon draft or complete | [Grant: send hex + icon files] |
| O14 | When the run happens and who runs it | Team A or B, date; after the Burst prototype chat | After the prototype; team and date [Grant] |

### Answers (Grant 2026-12-12: "use the recommended defaults")

| # | Answer |
| --- | --- |
| O1 | a) view-only |
| O2 | a) checked-in `agents/schedule.yaml` + Netting polls the public repo now; c) Netting as the scheduler is the long-term goal |
| O3 | c) opt-in projects, Project Iron opted in |
| O4 | a) CalDAV (Radicale) on Netting, read-only in Burst Run 1 |
| O5 | a) no feed in Run 1; b) `.ics` feed later |
| O6 | America/Chicago, Monday start |
| O7 | All 5 rules; 1 heavy run per device; 75 % per account window; business hours = Grant's working hours 9:00 AM – 9:00 PM Central (decided 2026-12-12) |
| O8 | a) no notifications; decide ntfy vs Web Push before the Hoard notify run |
| O9 | b) agent runs all Shared, Local = "this device" filter; Frag keeps its own Local default |
| O10 | a) a Send to Distill button per run |
| O11 | Fake server + contract in Run 1; port stays `[burst-port]` until Grant sets it (no default given; the fake server takes it from config) |
| O12 | 90 days of runs, 30 days of full logs, on Netting; outputs stay in Jolt until deleted |
| O13 | Answered (Grant 2026-12-12): mauve-gray `#8F8793`, icon set in `design/app-icons/Burst/` (white-on-mauve, black-on-transparent; Draft until Grant marks it complete) |
| O14 | After the prototype (now in `products/netting/desktop/apps/burst/`); runs from the queue, last (item 7), off hours |

Run setup below is replaced by the queue rules (`docs/run-queue.md`): branch `burst/run` cut from Grant's newest session branch; Planner and Coder Opus 5.5, Tester and Reviewer Sonnet; 9:00 PM – 9:00 AM Central, no new task after 8:30 AM. The run creates `PLAN.md`, `PROGRESS.md` and `tickets/B01.md`–`B12.md` at its start.

### Run setup (filled when scheduled)

- Brief: `SPEC.md`; tickets `tickets/B01.md` to `B12.md` (not cut yet); board in `PROGRESS.md`; plan in `PLAN.md`.
- Scheduled: [date, time Central] · Planner Opus 5.5, Coder Opus 5.5, Reviewer Opus 5.5, Tester Opus 5.5 (standard since 2026-12-09).
- Branch: `burst/run-1`, cut from `development`; task branches `task/B01-*` onward; one draft pull request into `development` at the end. Grant merges.
- Pre-run check: push access confirmed and "ready" posted on issue #2 before the run (dev plan, 2026-11-15).
- Start (UTC): 2026-12-14 09:51Z (Mon 3:51 AM Central), Burst Run 1 session 1, in parallel with Distill and Hoard (tonight only). Stop starting tasks 6:45 AM Central; park by 7:00 AM (replaces the 4 h 15 min rule) · Stop starting new tasks 4 h 15 min after the start or at the first usage warning.
- Starting state: nothing in `products/burst/` beyond this file and `SPEC.md`; Collide shell at the current `development` head.
- Rules: Collide SPEC "Rules of engagement" and the task loop (Coder → Reviewer → Tester, two review rounds, Blocked after two failed Coder cycles) apply unchanged, with `burst/run-1` as the integration branch.

### Grant: test on Windows 11 (after the run)

1. `cd products/burst/app && pnpm install && pnpm electron:dev` starts Burst with the fixture week.
2. Week view shows tonight's fixture runs at the right Central times; the now-line moves.
3. Lanes by device: the server PC lane shows the fixture overlap flagged.
4. Click a failed run: the log tail, outputs (open in Jolt), Open in Shatter and Send to Distill all respond.
5. Restart: view, filters and lanes come back as left.
6. DPI 100 % and 150 %, second monitor: grid lines and blocks line up.
