# Hoard — Run 1 Handoff (not started, `hoard/run`)

Updated 2026-12-11 by the Planner (Claude) with Grant. **Pre-run. Nothing built.** Brief: `SPEC.md` (spec + Run 1 Planner brief). Board H1–H10 not started. **Blocked on Grant: the OPEN decisions below.**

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
| OPEN-12 | Test phones | [ ] | |
| OPEN-13 | Offline cache | (A) metadata, thumbnails, opened files up to 100 MB | |
| OPEN-14 | Tablets | (A) same layout, scaled | |
| OPEN-15 | Photos sent with Ask to a cloud AI | [ ] To discuss; proposal in SPEC.md | |
| OPEN-16 | Run date | [ ] | |
| OPEN-17 | What the phone can do | Photos to Frag sessions; talk through Frag sessions; photos to Jolt for Collide; view and edit `.md`; no callouts | 2026-12-11 |
| OPEN-18 | New Frag session from the phone | [ ] (not answered) | |
| OPEN-19 | Where mobile ports open | Full screen in Hoard | 2026-12-11 |
| OPEN-20 | Who creates mobile ports | Shatter only | 2026-12-11 |

### Run setup (filled by the run)

- Branch: `hoard/run`, cut from `development` plus the latest `shatter/run` (icons in `design/app-icons/Hoard/`, the README stub). One draft pull request into `development` at the end. Grant merges.
- Pre-run check: every OPEN answered above; branch pushed; "ready" posted on issue #2.
- Start (UTC): [filled by the run] · Stop starting new tasks 4 h 15 min after the start or at the first usage warning.
- Planner Irileth (Opus 5.5), Coder Hrongar (Opus 5.5), Reviewer Farengar (Sonnet 5.5), Tester Lydia (Sonnet 5.5) (A).
- Must-have: H1–H8, H10.
