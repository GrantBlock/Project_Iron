# Hoard — Run 1 Handoff (Run 1 done, `hoard/run`)

Updated 2026-12-11 by the Planner (Claude) with Grant. **Pre-run. Nothing built.** Brief: `SPEC.md` (spec + Run 1 Planner brief). Board H1–H10 not started. **Grant 2026-12-12: "use the recommended defaults"; every OPEN item answered below; (A) items run as written. Board approved; ready for the run queue (item 4, after Distill).** The run folds in the 2026-12-12 decisions listed in `README.md` and follows the queue rules (`docs/run-queue.md`: branch from Grant's newest session branch, 9 PM – 9 AM, no new task after 8:30 AM, park and resume at a usage limit) in place of the 4 h 15 min and no-auto-resume lines.

## Stop note (Run 1, 2026-12-14, Planner Irileth)

**Run 1 is done:** every board task H1–H13 is Done on `hoard/run`. Each was tested first by Lydia, built by Hrongar, reviewed by Farengar and retested by Lydia, then squash-merged. Started 03:56Z (Sun 9:56 PM Central); every task finished by 7:00 AM Central (parallel with Distill Run 1 session 2). One 5-hour usage limit at ~09:49Z (3:49 AM Central): H11/H12 work in progress was committed and pushed, then resumed at the reset. Stop reason: board complete; Grant's 6:45 AM stop rule (`PLAN.md`). Draft pull request #20 (`hoard/run` → `development`) is open; nothing merged by an agent.

**Tests (final H10 run on `hoard/run` + H10):** lint and build clean, Vitest 340/340 (42 files), Playwright 573 passed and 1 skipped by design (phone-390 287, phone-360 286 + 1 ref board), 0 failed, at 390×844 and 360×800 (H13 also 820×1180) in Chromium against the fake Netting server. Reports per task in `reports/H<n>.md`, reviews in `reviews/`. Success criteria → tests table and phone checks in `TESTER-NOTES.md`.

**Parallel worktrees:** to fit the night, H4/H5/H7, then H6/H8/H9, then H11/H12/H13 ran in separate git worktrees on separate fake-server ports; each branch merged `hoard/run` before its squash. Only `products/hoard/` changed.

### For Grant (all (A) unless you change them; details in `ISSUES.md`)

1. **2026-12-12 decisions folded in as Stretch tasks** (ISSUES 6, Draft): H11 audio notes, H12 Talk through, H13 Distill inside Hoard; Ask hidden with no host (AI rule).
2. **Distill inside Hoard shares Hoard's origin and storage, no sandbox** (ISSUES 40): Distill T13 must use only its own storage keys; the frame's `allow=""` will block the microphone for Distill audio later.
3. **Contract additions, all Draft** for Netting core to review: `PATCH /me` (14), `recent` query, `GET /jolt/clips/{id}`, `/transcribe`, `/jobs/{id}`, `GET /uploads/{id}`, voice sessions (50), events `transcript.done`, `voice.turn`, `voice.state`. Packages live in `products/hoard/packages/` (2).
4. **For the Netting core team (H7):** the port proxy must send CORS exposing `X-Frame-Options`/CSP for Hoard's token-free HEAD probe and scope the open cookie per port host (20, `reports/H7-build.md`); `/hoard/distill` must not redirect to `/hoard/distill/` (41).
5. **Accent contrast:** white on `#9A7420` is 4.29:1; used only for large/bold labels (10).
6. **Photos:** HEIC uploads keep their location, with a visible notice (19); JPEG/PNG/WebP are stripped, fail-closed.
7. **Behaviour defaults:** rejected outbox items stay visible until discarded, no SSE backlog on first connect (12); CA-untrusted detection and full wipe (13); 403 keeps state with a notice (15); Back keeps the Markdown draft without a confirm, editor keeps editing the conflict copy (30, 31); outbox pauses while Netting is unreachable (47); Home composer targets the session with the latest activity; photo-only send; 64 KB clip limit counts characters, not bytes (H9).
8. **Set a number:** no audio clip size/length cap yet (H11).
9. **Design vs spec:** Home board vs spec (9); Notes in Distill is a 4th Home card (A).
10. **Test edits the Planner accepted:** ISSUES 8, 11, 16, 17, 18, 25, 26, 41, 45, 46, 48, 51, 53 (each marked "Planner, ISSUES n" in the test).
11. **Phone checks** you run (`TESTER-NOTES.md`): Tailscale + Headscale QR, CA trust, pair/revoke, HEIC/JPEG photos, Collide Recent within 10 s, `.md` round trip within 5 s, ports in Hoard and Shatter, offline open, DERP relay, fail2ban log, install to the home screen.

### Grant's answers (2026-12-14, Irileth's Q&A session)

- **Item 1, board H1–H10 → H13:** the board grew because the run folded in Grant's 2026-12-12 decisions (audio notes, Talk through, Distill inside Hoard) as Stretch tasks H11–H13 after H9. **Approved**, with Ask hidden with no host and tablets on the scaled phone layout (Distill screen full viewport).
- **Item 2, Distill mount:** same origin, no sandbox **approved**; Distill T13 uses only its own storage keys. **Next-run ticket:** the Distill frame gets `allow="microphone"` when Distill audio (Distill T16) lands.
- **Item 5, accent contrast:** keep `#9A7420`, white on gold only for large or bold labels.
- **Item 6, photos:** keep: HEIC uploaded as is with the visible notice; JPEG/PNG/WebP stripped, fail-closed.
- **Answered by voice (ElevenLabs Q&A call, 2026-12-14):**
  - Item 7, behaviour defaults: **approved** as built.
  - Item 8, audio clip cap: **5 minutes** (next-run ticket H14).
  - Items 3 and 4, contract additions and the Netting core items: **approved** as a contract-review ticket for Netting core (`products/netting/tickets/NT17.md`).
  - Item 9, Home: **follow the design board** (four cards, Scatter tab), not the spec (next-run ticket H15; where Open a port and Notes in Distill go is asked there).
  - Item 10 and the remaining (A) rows: **approved** as a set, including the Planner-accepted test edits (ISSUES 8, 11, 16, 17, 18, 25, 26, 41, 45, 46, 48, 51, 53).

### Next 3 tasks (suggested, Draft (not yet approved by Grant))
1. Netting core implements `products/hoard/packages/netting-api` (contract review with the Jolt, Frag, Shatter and Distill teams), the CA, the port proxy and the device list; then point Hoard at the real host.
2. Distill T13 web build mounted at `/hoard/distill/` (ISSUES 40 storage rule), and the microphone `allow` for Distill audio.
3. Grant's phone checks, then fixes from them; tablet layout (OPEN-14) and the deferred review nits in `reviews/*-r2.md`.

### Board

| ID | Task | Must/Stretch | Result |
| --- | --- | --- | --- |
| H1 | Scaffold (PWA), designengineering.ai-style shell, icons, fake Netting server, network-allowlist test | Must | Done |
| H2 | `packages/netting-api` + `packages/netting-client` (contract, SSE, backoff, cache, outbox, uploads) | Must | Done |
| H3 | Pairing (QR pre-auth key, private CA) and connection states | Must | Done |
| H4 | Home and computer detail | Must | Done |
| H5 | Jolt: Files, Clipboard, photo upload for Collide | Must | Done |
| H6 | Frag sessions: thread, Note, Ask, photos | Must | Done |
| H7 | Mobile ports (from Shatter, full screen in Hoard, health) | Must | Done |
| H8 | Markdown view and edit (no callouts) | Must | Done |
| H9 | Send a text clip from the phone | Stretch | Done (Stretch) |
| H10 | Test build and handoff | Must | Done |
| H11 | Audio notes + transcription (fake), folded in 2026-12-12 | Stretch | Done |
| H12 | Talk through screen (fake V8), folded in | Stretch | Done |
| H13 | Distill inside Hoard (mount, fake build), folded in | Stretch | Done |

Tests at the start: none (no app yet). At the end: see the Stop note.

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
