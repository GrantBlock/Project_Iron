# Run queue (weekly limits to Monday 2026-12-14 and Monday 2026-12-21, 7:00 AM Central)

Planner (Irileth), 2026-12-12. Grant: "get a queue going ... to utilize the complete weekly limit, resetting on monday at 7am". The queue is worked from this planning session (`session_01EJCU4GBPpheBtz1t9Pd1E6`) by scheduled wakes, because scheduled tasks cannot push.

## Rules (Grant, 2026-12-12)

- Grant's working hours are **9:00 AM – 9:00 PM Central**. Agents run **9:00 PM – 9:00 AM** only. Daytime runs **only when Grant says so** that day.
- Whatever is next in the queue moves up to the next open window; no run waits for a fixed night.
- Use the whole weekly limit by Monday 7:00 AM: at a 5-hour limit, park and push, and the hourly wake resumes after the reset. Stop starting tasks at 8:30 AM and finish by 9:00 AM.
- **Extended past the Monday reset (Grant 2026-12-12):** the queue keeps going in off hours only (9:00 PM – 9:00 AM Central) through the next weekly limit, to Monday 2026-12-21 9:00 AM.
- **One report per run session (one 5-hour usage window) on issue #2, covering every project worked in it, as a sprint summary; no separate report per project or for a short extra session (Grant 2026-12-13, replaces "every run session posts its own report"). The queue does not wait for Grant's review of earlier pull requests (Grant 2026-12-13).**
- **Demo app list (Grant 2026-12-14):** every app run with a web build adds or updates its own row in `tools/iron-demo/apps.json` (name, folder, build and serve commands, port; it runs on the Netting Boxx) before its handoff, so Shatter's Builds panel can start, stop and open it. Until Shatter Run 2 creates the file, the row goes in the run's `HANDOFF.md` for Shatter Run 2 to copy.
- Models (A, as Shatter night 2): Coder Opus 5.5, Tester and Reviewer Sonnet.

## Tonight, Mon 2026-12-14 → Tue 9:00 AM (Grant 2026-12-14)

Grant: "I want Shatter Run 2 and Netting on tonight's schedule." One lane at a time (Grant 2026-12-14, 10:28 AM), in this order:

1. **Netting core Run 2** (`products/netting/RUN2.md`, NR1–NR7 + NT17; branch `netting/run`): makes Netting OS installable on the Boxx. Goes first because Grant waits for it to set up the Boxx.
2. **Shatter Run 2** (`products/shatter/RUN2.md`; branch `shatter/run2`): the demo launcher on the Omen / work laptop (S12–S14, S16), then the rest of its order.

Distill Run 1 (its remaining stretch items, including T13 web build), Hoard and Burst follow-ups wait until both are done or parked. Each run parks and pushes at a usage limit; the next wake resumes the same run, and the second run starts only when the first one's board is done.

## Queue

| # | Window | Run | Ready? |
|---|---|---|---|
| 1 | Sat 12-12 9:00 PM → Sun 9:00 AM | **Frag Run 1**, continue from `frag/run` (T1–T3 done in Grant's session on 12-11), T4 onward | Yes: `START.md`, defaults D1–D25, design in `products/frag/design/` |
| 2 | Sun 12-13 9:00 PM → Mon 9:00 AM | Finish Frag Run 1, then the first ready item below | Frag yes |
| 3 | after Frag | **Jolt Run 1** | **Yes** (Grant 2026-12-12: J1–J12 answered in `SPEC.md` "Decisions J1–J12"; board T1–T11 + T9b approved) |
| 4a | after Jolt | **Distill Run 1** (Grant 2026-12-12: after Jolt, before Hoard) | **Yes** (Grant 2026-12-12: board T1–T16 approved; `SPEC.md` draft v5); design in `products/netting/desktop/apps/distill/` |
| 4 | after Distill | **Hoard Run 1** | **Yes** (Grant 2026-12-12: recommended defaults; board H1–H10 approved; the run folds in the 2026-12-12 decisions in `products/hoard/README.md`) |
| 5 | when 3–4 are not ready | **Shatter Run 2** (`products/shatter/RUN2.md`; goal 2026-12-14: Shatter as the viewer for every Project Iron build, S12–S16) | **Yes** (Grant 2026-12-14: "approved on all"; highest priority: every Project Iron app runs and can be demoed in Shatter (S12–S14, S16); host kept; S3, S4, S5 and the Netting change list in Shatter Run 3; S9 rows added as Grant approves them) |
| 6 | after Hoard | Netting OS: Netting core Run 1, including voice V1–V9 (Grant 2026-12-12) | **Yes** (Grant 2026-12-12: defaults for every conflict and OPEN; brief `products/netting/HANDOFF.md`, `SPEC.md`; Run 1a core + Agent + desktop app, Run 1b voice) |
| 6b | tonight first (Grant 2026-12-14) | **Netting core Run 2** (`products/netting/RUN2.md`: installable `.deb`, one install guide, follow-ups, NT17) | **Yes** (Grant 2026-12-14) |
| 7 | last (new apps go on the end, Grant 2026-12-12) | **Burst Run 1** | **Yes** (Grant 2026-12-12: O1–O14 recommended defaults, board approved; icon and `#8F8793` received) |

Not in the queue: Collide (Grant is using it and working on it himself), Designer (DEAI, parked; except the light theme run below), Lite (parked), Team A routines (paused).

## Wakes (this session)

- Sat 9:00 PM: start queue item 1. Hourly resume checks 10:05 PM – 8:05 AM. 
- Sun 9:00 PM: start queue item 2. Hourly resume checks 10:05 PM – 8:05 AM.
- Mon 12-14 to Mon 12-21 (extended, Grant 2026-12-12): every night 9:02 PM start check, hourly resume checks to 8:02 AM; nothing in working hours. Same scheduled task, end date moved to Mon 2026-12-21 9:00 AM.
- The Frag planning session's own 8:30 PM, 10 PM and 3 AM wakes are disabled (they would start Frag from the wrong branch).

## Tonight, Tue 2026-12-15 → Wed 9:00 AM (Grant 2026-12-15)

1. **Netting NR8–NR10** (`products/netting/RUN2.md` "Added 2026-12-15"; branch `netting/run`): first admin user at first-run, core TLS from the Netting CA, handoff. Grant: "Build admin and TLS" before the Boxx install.
2. **Shatter Run 2** (`products/shatter/RUN2.md`; branch `shatter/run2`), as queued.

**Order changed (Grant 2026-12-15, 8:55 PM): "shatter run, netting, and then jolt".** One lane at a time:

1. **Shatter Run 2** (`products/shatter/RUN2.md`; branch `shatter/run2` from `origin/development`).
2. **Netting NR8–NR10** (`products/netting/RUN2.md` "Added 2026-12-15"; branch `netting/run`; PR #22 is merged, so a new draft PR).
3. **Jolt Run 2** (branch `jolt/run2` from `origin/development`). Draft (not yet approved by Grant): scope is the picker rework to prototype v2 ("Open from another app" in `products/jolt/README.md`; no separate picker window, Open in <host>, the clipboard the only embedded part) plus Jolt's open follow-ups in `ISSUES.md`. The run writes `products/jolt/RUN2.md` first. It uses the (A) defaults for the two SPEC "Still OPEN" picker items: (A) rework T8's Picker and Save picker into the full-app flow in this run; (A) the Save variant opens the full app with a "Save here" bar. Grant reviews both in the PR.

**Jolt Run 2 approved; pause after it (Grant 2026-12-15, 10:0x PM).** "Approve Jolt Run 2, stop after jolt run 2 to conserve usage, I want to fully test and get the local versions working on Collide, Shatter, and Jolt while setting up the Netting OS. ... resume monday night of next week, until I see to start sooner."

- Jolt Run 2's scope and both picker defaults above are approved (no longer Draft): rework T8's Picker and Save picker into the full-app flow in this run; the Save variant opens the full app with a "Save here" bar.
- Order stays: Shatter Run 2 → Netting NR8–NR10 → Jolt Run 2. Each finishes its board (over more nights if needed). Then the queue starts nothing.
- The queue resumes Mon 2026-12-21 at 9:00 PM Central with the first ready item here, unless Grant starts it sooner.

## Mon 2026-12-21 9:00 PM: Design Engineering light theme first (Grant 2026-12-18)

Grant: "Put the light mode in the overnight scope on monday." When the queue resumes on Monday 12-21 at 9:00 PM Central, this run starts first, in its own lane. The queue items above wait until its board is done or parked.

- **Run:** Design Engineering light theme. Light and dark for the prototype, and promo pictures that switch with the page's light/dark button.
- **Added (Grant 2026-12-18, "Add to Monday"):** the phone version of the promo site shows the prototype's phone screens (LT6 in the brief).
- **Brief:** `Builder v0.1/design/specs/light-theme-run.md` in the private Design Engineering repository (on `origin/development` once merged, else on `claude/affectionate-edison-mr7blf`). Board LT1–LT7. Branch `deai/light-theme`. One draft PR into that repository's `development`.
- **Session:** source_url is the Design Engineering repository, not Project_Iron. Same environment, model opus, tags [deai, run-queue], title "DEAI light theme Run 1 — session <n>". Prompt: "You are Irileth (Planner) running the Design Engineering light theme run. Read `Builder v0.1/design/specs/light-theme-run.md` and follow it exactly, starting with its Setup. Stop starting tasks at 8:30 AM Central and finish by 9:00 AM."
- **Report:** the usual sprint summary on issue #2, naming it only "Design Engineering light theme". This repository is public, so no other details.
- **Ready:** Yes (Grant 2026-12-18). Its design choices are Draft for Grant's review in its PR.
