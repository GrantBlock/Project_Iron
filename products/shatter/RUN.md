# Shatter: Run 1 setup

2026-12-10 · Planner (Irileth) with Grant. Brief: `START.md` (v9, Grant 2026-12-10; replaces the renamed v6). D9, D27–D29 and D34 are decided (recommended defaults). Lines marked (A) are assumptions the run uses until Grant answers.

## Decided by Grant (2026-12-10)

- **Run tonight at 10:00 PM Central**, 2026-12-10.
- **Name: Shatter** (was Netting). App name, window title, tray, installer, `shatter` command, folders `%USERPROFILE%\Shatter\` and `%APPDATA%/Shatter/`, product folder `products/shatter/`.
- **Icons (Grant 2026-12-10): two kinds.**
  - **Out of the app: the coloured icon**, white on olive `#6C7464` (`design/icons/shatter-icon-512.svg`, `favicon.svg`, and `icon.png` (512) / `icon.ico` (16–256) made from it). Used for the Windows app icon, **tray icon** (Grant 2026-12-10), installer, taskbar, desktop and Start menu shortcuts, and the browser favicon of the D15 page.
  - **Inside the app: the plain mark, always the same colour as the text around it.** `design/icons/shatter-mark.svg` uses `fill="currentColor"`; the app inlines it (no `<img>`), so it follows the font colour of each theme: black-ish on light themes, white on dark. Fixed copies for places that can't inherit a colour: `shatter-mark-black.svg/.png` and `shatter-mark-white.svg/.png` (transparent).
  - `design/screens/` already uses the inline colour-matched mark in place of the coloured icon.
- Everything already decided in `START.md` v9 (D1–D8, D17–D26, D30, D33).
- **Right sidebar, Run 1 (D30, D33): Clipboard and Copies only.** Frag is a later run: no Frag rows, placeholders, Host API or `packages/frag` in Run 1; keep the row order and room for it (START.md "Right sidebar").

## Open decisions: recommended defaults approved by Grant (2026-12-10)

| ID | Decided (Grant 2026-12-10: "use the recommended defaults") |
| --- | --- |
| D9 Layout | The right sidebar from D30 (Clipboard and Copies only in Run 1) and the design canvas, copied to `design/screens/` with the new name and icon: screens 1 (live view), 1b (take snip), 1c (panels collapsed), 1d (add port), 1e (new file), 2 (full-screen VNC), 3 (Settings), plus improvements 1, 2, 4, 5, 6 from screen 4. Improvement 3 (Live/Mark) waits for Run 2. |
| D27 Claude Code summaries | b) session-end hook writes the summary `.md` into the inbox folder, plus the D22 copy field as backup. |
| D28 Collide transfer | a) Shatter watches Collide's save folders (paths read from Collide's settings); no Collide change. |
| D29 Claude/ChatGPT replies | a) capture what Grant copies from those apps, tagged by app; never read the apps' private data. |
| D34 How Shatter includes Collide | a) Run 1 takes Collide's files only by watching its save folders (D28); Collide as a viewing-area tab type waits for Run 2. |

Placeholders the run uses until Grant provides them: host PC `[host-pc]`, nodes `[pc-1]`, `[pc-2]`, `[pc-3]`; test sessions are made up and marked as samples; Collide save folders default to Collide's own default.

## Cloud limits (A)

- No tailnet, Windows or real VNC servers in the cloud. The mesh VPN is self-hosted Headscale with its DERP relay (Grant 2026-12-12); the Tailscale client is driven through an adapter over the `tailscale` CLI (`status --json`, `up`, `down`) against Headscale, with a fake CLI for tests. Windows-only pieces (private-clip flag, Credential Manager, UltraVNC start/stop) sit behind adapters with unit tests and go in `TESTER-NOTES.md` for Grant to check on Windows.
- "3 PCs" in tests: three Shatter instances on one machine on different ports and data folders (one host, two connected).
- Embedded VNC (T8) is tested against TigerVNC/x11vnc in the container if it can be installed; otherwise against a fake RFB server.
- No GitHub hosting of Shatter data and no Claude or OpenAI API calls in the app, ever (use case).

## Team, models and schedule

Same roles and task loop as the Collide, Lite and Designer runs (`../collide/SPEC.md`, `../designer/RUN.md`): the Planner session runs Lydia (Tester, tests first) → Hrongar (Coder) → Farengar (Reviewer) → Lydia (tests) per task, all on **Opus 5.5** (standard since 2026-12-09); Haiku 5.5 for read-only file searches. At most 2 review rounds; 2 failed Coder cycles → Blocked with a row in `ISSUES.md`. Commit and push after every task. From 4 h 15 min after the start, or at the first usage warning, start no new task: finish or park, update `HANDOFF.md`, push. Integration branch **`shatter/run`**, cut from the planning branch `claude/wizardly-mccarthy-8aivw6` (it holds `development`, Grant's latest session branches including Collide Run 4b and the new Collide icon, and this brief). One draft pull request into `development`. No agent merges.

| Session | Time (Central) | Does |
| --- | --- | --- |
| 1 | 10:00 PM, 2026-12-10 | Push check, then T1 onward |
| 2 | 3:00 AM, 2026-12-11 (5 hours later, when the limit resets) (A) | Continues from `HANDOFF.md` until the board is done or usage reaches 75%; stops by 7:00 AM (Grant's hours) |

How it starts: scheduled tasks cannot push to this repository (`docs/current-issues.md` row 8), so the run starts as the Designer run did: a scheduled wake into the planning session (`session_01EJCU4GBPpheBtz1t9Pd1E6`) at 10:00 PM, which starts the run session in the Project_Iron environment on Opus 5.5 with the repository attached, then checks that it started (`trig_01HXzXY3EaJmAM3ma94E1dJx`). Session 2 is a second wake at 3:00 AM (`trig_0157aEwqbjgwzEX24MFTf2mC`) that starts a continuation session if session 1 has stopped. Both need this planning session to stay reachable.

## Night 2: finish Run 1 on 2026-12-11 (Grant 2026-12-11)

Night 1 did T1–T3; the 5-hour limit stopped it twice (10:38 PM and 3:46 AM). Grant: **stretch usage for the rest of Run 1**, and **Frag moves to the night of 2026-12-12**.

- **Models (replaces "all on Opus 5.5" for the rest of Run 1):** Planner and Coder (Hrongar) Opus 5.5; Tester (Lydia) and Reviewer (Farengar) **Sonnet 5.5**; read-only searches Haiku 5.5. Coder effort medium (A), high only for T8 (VNC).
- **Leaner loop (A):** one review round, then the Planner fixes nits itself; the Tester runs the task's own specs plus `pnpm test` and lint, and the full e2e and reference suites once every two tasks and at the end; subagents report in under 150 words; the Planner reads reports, not files.
- **Restart at each limit reset:** 10:00 PM start, then a wake every hour from 11:05 PM to 6:05 AM. A wake that finds the run stopped at the usage limit resumes it; otherwise it does nothing. Stop by 7:00 AM Central.
- **Grant 2026-12-11:** `resedit` approved for T11 (exe icon and version without Wine, `win.signAndEditExecutable: false`, `afterPack` step; add the PLAN.md dependency line). Shatter's (A) rows in ISSUES.md are approved. Grant's inputs (host PC, tailnet names, Collide save folders, Claude Code project folders, sessions, ports, summary wording, Control rule) are **Settings fields**, auto-filled where Shatter can find them (the Tailscale client's status from Headscale for nodes, Collide's settings for its save folders), placeholders otherwise; add them to the Settings card in the task that uses each.
- **Collide first (Grant 2026-12-11: priorities Collide, Shatter, Frag, Jolt, Hoard):** before Shatter work, do Collide's test build: `products/collide/tickets/T51.md`, with `resedit` instead of Wine (approved 2026-12-11); upload only to the `windows/test/` folder, never the live feed. If it fails twice, park it in ISSUES and go on to Shatter.
- **Order:** finish T4 (on `shatter/T4-collide-transfer`), T5 (tests on `shatter/T5-clipboard`), T6, then T11 (test build), then T7–T10 if usage remains.

## Task board

`START.md` "Run 1 scope" is the board, with these changes: every "Netting" is "Shatter"; T1 places the coloured icon (`design/icons/icon.png`, `icon.ico`, `favicon.svg`) in `products/shatter/app/electron/icons/` for out-of-app use, and the `currentColor` mark (`shatter-mark.svg`) in the app's design system as an inline icon component for every in-app use (header, sidebar, splash, About), with a test that the mark's colour equals the computed text colour in a light and a dark theme; T1 adds a reference harness against `design/screens/` (specs pass on the screens first, as in the Collide and Designer runs, with a read-only `window.__shatter.state()` hook).

**Must:** T1–T6 and T11 (core line). T7–T10 if usage remains. Anything not reached rolls to Run 2 in the same order.

## Run session prompt

```
You are Irileth (Planner) running Shatter Run 1. Read CLAUDE.md, agents/teams.md, products/shatter/RUN.md, products/shatter/START.md, products/designer/RUN.md and products/collide/SPEC.md. First check you can push: create shatter/run from origin/claude/wizardly-mccarthy-8aivw6, push it, and stop at once if the push fails. Write the start time in products/shatter/HANDOFF.md, create products/shatter/SPEC.md, PLAN.md, PROGRESS.md, ISSUES.md, TESTER-NOTES.md and tickets/T1.md to T11.md from START.md and RUN.md (assumptions marked (A)), then work the board from T1 with the task loop, using subagents for Tester (Lydia), Coder (Hrongar) and Reviewer (Farengar), all on Opus 5.5. The app is named Shatter and uses the icon in products/shatter/design/icons/. Commit and push after every task. Never merge into development or main. At the end, open one draft pull request from shatter/run into development and post the night's report on issue #2 in the format in docs/morning-report.md.
```

## Open questions for Grant

1. The items in `START.md` "What Grant still needs to provide" (host PC, tailnet names, Collide folders, Claude Code project folders, test sessions, ports, sample summary, Control rule): placeholders for Run 1 (Grant 2026-12-10); Grant supplies them later.
