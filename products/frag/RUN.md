# Frag: Run 1 setup

2026-12-10 · Planner (Irileth) with Grant. Brief: `START.md` (v8, Grant 2026-12-10). Lines marked (A) are assumptions the run uses until Grant answers. **Draft (not yet approved by Grant):** everything below except the lines marked "Grant".

## Decided by Grant (2026-12-10)

- ~~Run the night of 2026-12-11~~ **Moved one night later (Grant, 2026-12-11): Frag Run 1 runs the night of 2026-12-12 (Central), so Shatter Run 1 can finish first.** It still waits for Grant's Frag design. Start time 10:00 PM Central (A).
- Everything in `START.md` section A (D-A1 to D-A12) and D24.
- **Design (Grant, 2026-12-11):** the "Frag prototype" artifact (`LQZpMb48spVS6ugqC3gFRt`, a web page) and the newest "Frag app favicon design" canvas (`QJNfGt3Jvv4xh5nuD4MmLR`; the older canvas `UT4ycsnyKTkowLxWmt3cpE` is superseded). The prep check copies their latest versions into `design/`.
- **Open decisions (Grant, 2026-12-11): Frag D1–D25 and Shatter D31–D32 use the brief's recommended defaults** (listed in the next section).

## The design (Grant, before the prep check on 2026-12-12)

The run is tested against Grant's design, the same way as the Collide, Lite, Designer and Shatter runs. Where it goes and what it needs: `design/README.md`.

- **Gate:** the run starts only if `design/screens/` holds Grant's screens (copied from his design canvas at the 8:30 PM prep check). If the design isn't ready by then, the run does not start and waits for Grant's word (A).
- **D12 (layout approval before T6):** Grant's finished design counts as the approved layout for the Ask panel and the Local/Shared sidebar (A).
- **Icons:** same two kinds as Collide and Shatter (A). Out of the app: the coloured pixel-octopus icon (D8). Inside the app: a plain `currentColor` mark that matches the text colour. If the design has no icon, the run uses a `[placeholder]` octopus and lists it for Grant.

## Open decisions: recommended defaults approved by Grant (2026-12-11)

Every open decision in `START.md` section B takes its **bold** recommended default: D1 Claude Code CLI · D2 in-process package · D3 button + Ctrl+Shift+F · D4 docked right · D5 whole viewing area · D6 7-day Local captures · D7 per document · D8 pixel octopus · D10 Frag + Thud on, Batter + Quiver off · D11 General, CAD, PLC/automation, Windows/software, Documents · D13 files and web pages · D14 one panel per window · D15 port 3700 · D16 threads/captures Local, packs Shared · D17 two groups + badge · D18 ask once, text only · D19 `packages/scope/` · D20 rename to Shared · D21 `Frag/Local/`, `Frag/Shared/` · D22 queue offline · D23 pinned versions · D25 Frag (standard) on first run.

Shatter's brief leaves two decisions for this run (Grant 2026-12-11, recommended defaults): **Shatter D31 a)** Frag is allowed under Shatter's "no API" rule, since it uses the Claude Code CLI with no key; **Shatter D32** web pages and VNC frames, Local by default, Pause capture, no capture while the VNC stream is stale.

**D1 changed (Grant 2026-12-12):** all AI goes through Netting core; with no Netting host reachable, Frag calls Claude directly only if this device is connected to Claude, otherwise AI actions are hidden. Netting core is not built yet, so Run 1 builds T4 as in `START.md` D1 (A): a Netting core route stub plus the direct-Claude route through the Claude Code CLI (same fake `claude` script in tests).

Brief fixes the run applies (A): `Capture.app` is `frag | collide | shatter` (the brief lists shatter twice); "chat history (bottom to top)" means newest message just above the message box.

## Depends on Shatter Run 1

- **Gate (Grant, 2026-12-11):** the 10 PM start checks that Shatter Run 1 has finished (`origin/shatter/run`, `products/shatter/HANDOFF.md`, no Shatter run session still working). If it is still running, the Frag run does not start and Grant is told.

- Frag's integration branch is cut from this planning branch with `origin/shatter/run` merged in, if it exists, so the Shatter adapter builds on Shatter's code. Shatter's draft pull request is not merged by the Frag run.
- **Shatter half of T8 only if `shatter/run` has the right sidebar (Shatter T5) and a viewing area to capture (Shatter T7 web view or T8 VNC).** If not, T8 does the Collide adapter only and the Shatter adapter rolls to Run 2 (A).
- Shatter D34 a): Collide is not embedded in Shatter's viewing area yet, so in Run 1 Frag in Shatter sees Shatter's own viewing area only; the "Collide" viewing area in Shatter comes with Shatter Run 2.
- The Collide adapter changes `products/collide/app` behind a Frag toolbar button and panel; Collide's own tests must still pass. Collide 0.1.2 (new icon) is not rebuilt.

## Cloud limits (A)

- **Engine:** no real Claude Code CLI calls from the app at night. The engine adapter calls `claude -p` through an adapter; tests use a fake `claude` script that returns recorded JSON answers (one per character, subject and error state: missing, signed out, over limit, timeout). The Windows CLI image spike (R2) goes in `TESTER-NOTES.md` for Grant.
- **Tailnet:** "3 PCs" in tests are three Frag instances on one machine on different ports and data folders (one host on 3700, two Connected), as in Shatter.
- **Windows:** no `.exe` builds (T12 runs Linux builds and the test suites only; Windows x64 builds wait for Grant's word). Windows-only checks go in `TESTER-NOTES.md`.
- **Test screenshots:** until Grant gives 10–20 real ones, tests use made-up screens marked as samples (no customer data, public repository).

## Character packs

- `packs/frag/` (standard): no character layer (D-A11, D24), default app icon.
- `packs/thud/`: Thud's profile comes from `Agent_Profile_Setup.md` (D-A6). **That file is not in this repository.** If Grant hasn't added it to `design/characters/` by the prep check, Thud's personality, motto and art are `[placeholder]` text marked for Grant, and the pack format is still built and tested (A).
- `packs/batter/`, `packs/quiver/`: folders and profiles present, `enabled: false` (D10), same placeholder rule.

## Team, models and schedule

Same roles and task loop as the Collide, Lite, Designer and Shatter runs (`../collide/SPEC.md`, `../shatter/RUN.md`): the Planner session runs Lydia (Tester, tests first) → Hrongar (Coder) → Farengar (Reviewer) → Lydia (tests) per task, all on **Opus 5.5**; Haiku 5.5 for read-only file searches. At most 2 review rounds; 2 failed Coder cycles → Blocked with a row in `ISSUES.md`. Commit and push after every task. From 4 h 15 min after the start, or at the first usage warning, start no new task: finish or park, update `HANDOFF.md`, push. Integration branch **`frag/run`**, cut from the planning branch `claude/happy-edison-u0x6j8` (it holds Grant's latest session branches, including Shatter v9 and the Collide icon) with `origin/shatter/run` merged if present. One draft pull request into `development`. No agent merges.

| Step | Time (Central) | Does |
| --- | --- | --- |
| Prep check | 8:30 PM, 2026-12-12 | Planning session: finds Grant's Frag design, copies it to `design/screens/` (and icons, character art), records any answers Grant gave, pushes. If no design: tells Grant and does not start the run |
| Session 1 | 10:00 PM, 2026-12-12 | Checks the design and Shatter gates, then push check, then T1 onward |
| Session 2 | 3:00 AM, 2026-12-13 | Continues from `HANDOFF.md` until the board is done or usage reaches 75%; stops by 7:00 AM |

How it starts: as for Shatter, scheduled tasks cannot push (`docs/current-issues.md` row 8), so each step is a scheduled wake into this planning session (`session_01EJCU4FvVP7FETurPp7d9e8`), which starts the run session in the Project_Iron environment on Opus 5.5 with the repository attached. Wakes: prep `trig_01JtEgyxWu7HZSWBNxEbKdmv`, start `trig_015VHFt7K1PiJAuTtNRhoEWi`, session 2 `trig_01TwezqiXkPReSXz7hhWj1To`. Needs this planning session to stay reachable.

## Task board

`START.md` "Run 1 scope" is the board (T1–T12), with these changes:
- T1 also adds `docs/LOCAL-SHARED.md` (improvement 8).
- T3 adds a reference harness against `design/screens/` (specs pass on the screens first, then on the app) with a read-only `window.__frag.state()` hook: active character, subject, viewing area, thread messages, scope of each item, engine status, host status.
- T11 places the coloured icon in `products/frag/app/electron/icons/` and the `currentColor` mark as an inline icon component, with a test that the mark's colour equals the text colour in a light and a dark theme.
- T12: Linux builds and the full suites in all three apps; no Windows `.exe` (above).

**Must:** T1–T7 and the Collide half of T8 (core line). Shatter half of T8 if Shatter Run 1 allows it (above). T9–T11 if usage remains. Anything not reached rolls to Run 2 in the same order.

**Lanes:** Team A only. Folders it may change: `products/frag/`, `packages/frag/`, `packages/scope/`, `docs/LOCAL-SHARED.md`, and for T8 only the Frag adapter files in `products/collide/app/` and `products/shatter/app/`.

## Run session prompt

```
You are Irileth (Planner) running Frag Run 1. Read CLAUDE.md, agents/teams.md, products/frag/RUN.md, products/frag/START.md, products/frag/design/README.md, products/shatter/RUN.md and products/collide/SPEC.md. First check you can push: create frag/run from origin/claude/happy-edison-u0x6j8, merge origin/shatter/run into it if that branch exists, push it, and stop at once if the push fails. Write the start time in products/frag/HANDOFF.md, create products/frag/SPEC.md, PLAN.md, PROGRESS.md, ISSUES.md, TESTER-NOTES.md and tickets/T1.md to T12.md from START.md and RUN.md (assumptions marked (A)), then work the board from T1 with the task loop, using subagents for Tester (Lydia), Coder (Hrongar) and Reviewer (Farengar), all on Opus 5.5. The design in products/frag/design/ is the reference. No real Claude Code CLI calls and no Windows builds. Commit and push after every task. Never merge into development or main. At the end, open one draft pull request from frag/run into development and post the night's report on issue #2 in the format in docs/morning-report.md.
```

## What Grant needs to provide before 8:30 PM on 2026-12-12

1. ~~The Frag design~~ Given (Grant 2026-12-11): the two artifacts above.
2. `Agent_Profile_Setup.md` (Thud, Batter, Quiver), into `design/characters/` or as a link.
3. ~~D1–D25~~ and 4. ~~Shatter D31–D32~~: recommended defaults (Grant 2026-12-11).
5. Still placeholders for Run 1 unless given: which PC is Frag's tailnet host `[host-pc]`, the 10–20 real test screenshots, the test plan, Claude Code CLI signed in on each PC (for Grant's Windows checks, not the night run).
