# Hoard — Run 1 Handoff (in progress, `hoard/run`)

Updated 2026-12-11 by the Planner (Claude) with Grant. **Pre-run. Nothing built.** Brief: `SPEC.md` (spec + Run 1 Planner brief). Board H1–H10 not started. **Grant 2026-12-12: "use the recommended defaults"; every OPEN item answered below; (A) items run as written. Board approved; ready for the run queue (item 4, after Distill).** The run folds in the 2026-12-12 decisions listed in `README.md` and follows the queue rules (`docs/run-queue.md`: branch from Grant's newest session branch, 9 PM – 9 AM, no new task after 8:30 AM, park and resume at a usage limit) in place of the 4 h 15 min and no-auto-resume lines.

### Board

| ID | Task | Must/Stretch | Result |
| --- | --- | --- | --- |
| H1 | Scaffold (PWA), designengineering.ai-style shell, icons, fake Netting server, network-allowlist test | Must | Not started |
| H2 | `packages/netting-api` + `packages/netting-client` (contract, SSE, backoff, cache, outbox, uploads) | Must | Not started |
| H3 | Pairing (QR pre-auth key, private CA) and connection states | Must | Not started |
| H4 | Home and computer detail | Must | Not started |
| H5 | Jolt: Files, Clipboard, photo upload for Collide | Must | Not started |
| H6 | Frag sessions: thread, Note, Ask, photos | Must | Not started |
| H7 | Mobile ports (from Shatter, full screen in Hoard, health) | Must | Not started |
| H8 | Markdown view and edit (no callouts) | Must | Not started |
| H9 | Send a text clip from the phone | Stretch | Not started |
| H10 | Test build and handoff | Must | Not started |

Tests at the start: none (no app yet).

### For Grant

- **Answer before any run:** the items still Open in `SPEC.md` (table "OPEN decisions"): 12, 15, 16, 18. Record each answer below and as a dated `[stated]` line in `docs/agentic-dev-plan.md`, Decided so far.
- **Naming conflict to clear up:** `products/hoard/README.md` (on `shatter/run`) and `products/shatter/SPEC.md` still describe the server as the Shatter host on port 3600 with Tailscale. Grant's 2026-12-11 model: **Netting** is the server (Headscale, DERP relay, fail2ban on 443), and **Shatter** is remote desktop and app sessions over VNC/noVNC. This spec follows the new model. OPEN-3 decides how Run 1 bridges the gap.
- **Dependencies on other briefs:** Jolt's brief (Local/Shared, clipboard history) and Netting core's API don't exist yet. Hoard's `packages/netting-api` contract becomes the first draft of Netting core's API, so the Jolt and Netting runs should review it rather than invent their own.
- **Changes for other teams (logged, not built here):** Frag runs sessions on the server so the phone can add notes and Ask; Shatter's Open port gets "Show on phones" and the Netting proxy URL; Collide's Recent shows photos uploaded from Hoard; Netting core implements the contract, the CA, the port proxy and the device list.
- **Roadmap slot:** `docs/app-roadmap.md` has Hoard Run 1 on Wed 2026-12-16, after the Jolt brief (OPEN-16).

### Answers

| # | Decision | Answer | Date |
| --- | --- | --- | --- |
| OPEN-1 | Platform | PWA, like the designengineering.ai mobile app | 2026-12-11 |
| OPEN-2 | Shatter on the phone | No remote desktop; only mobile ports for AI projects, which also work in Shatter | 2026-12-11 |
| OPEN-3 | Server for Run 1 | Contract + fake Netting server; real Netting core later | 2026-12-11 |
| OPEN-4 | Must list | Status, Jolt, Frag, mobile ports (see OPEN-17) | 2026-12-11 |
| OPEN-5 | Tailnet join | Dashboard QR with a single-use pre-auth key | 2026-12-11 |
| OPEN-6 | HTTPS certificate | Private CA installed on each phone | 2026-12-11 |
| OPEN-7 | Notifications | None in Run 1 | 2026-12-11 |
| OPEN-8 | Photos | (A) manual uploads to Jolt and Frag; no camera-roll backup | not answered |
| OPEN-9 | Photo metadata | (A) strip location, keep the rest | not answered |
| OPEN-10 | License | (A) AGPLv3 + commercial dual | not answered |
| OPEN-11 | Distribution | Not needed (PWA) | 2026-12-11 |
| OPEN-12 | Test phones | Default (no recommendation given): Run 1 tests at 390×844 and 360×800 in the cloud; `TESTER-NOTES.md` names the phones as `[grant-iphone]`, `[grant-android]` until Grant fills them in | 2026-12-12 |
| OPEN-13 | Offline cache | (A) metadata, thumbnails, opened files up to 100 MB | |
| OPEN-14 | Tablets | (A) same layout, scaled | |
| OPEN-15 | Photos sent with Ask to a cloud AI | The spec's proposal: Ask follows Frag's own Local/Shared and AI rules; Hoard adds nothing of its own (all AI through Netting core) | 2026-12-12 |
| OPEN-16 | Run date | From the run queue, after Distill, off hours (`docs/run-queue.md`) | 2026-12-12 |
| OPEN-17 | What the phone can do | Photos to Frag sessions; talk through Frag sessions; photos to Jolt for Collide; view and edit `.md`; no callouts | 2026-12-11 |
| OPEN-18 | New Frag session from the phone | Default (no recommendation given): not in Run 1; the phone adds to existing sessions only (smallest scope); Later | 2026-12-12 |
| OPEN-19 | Where mobile ports open | Full screen in Hoard | 2026-12-11 |
| OPEN-20 | Who creates mobile ports | Shatter only | 2026-12-11 |

### Run setup (filled by the run)

- Branch: `hoard/run`, cut from `development` plus the latest `shatter/run` (icons in `design/app-icons/Hoard/`, the README stub). One draft pull request into `development` at the end. Grant merges.
- Pre-run check: every OPEN answered above; branch pushed; "ready" posted on issue #2.
- Start (UTC): **2026-12-14 03:56Z** (Sun 2026-12-13 9:56 PM Central), Planner Irileth, in parallel with Distill Run 1 session 2. Queue rules apply (Grant 2026-12-13): stop starting tasks at 8:30 AM Central, finish by 9:00 AM; at a usage limit park and push.
- Branch: `hoard/run` cut from `0f16873` with `origin/distill/run` merged (up to date), pushed 03:58Z (ISSUES 1). Run files: `PLAN.md`, `PROGRESS.md`, `ISSUES.md`, `TESTER-NOTES.md`, `tickets/H1–H13.md` (H11–H13 are the folded-in 2026-12-12 decisions, Stretch, Draft).
- Planner Irileth (Opus 5.5), Coder Hrongar (Opus 5.5), Reviewer Farengar (Sonnet 5.5), Tester Lydia (Sonnet 5.5) (A).
- Must-have: H1–H8, H10.
