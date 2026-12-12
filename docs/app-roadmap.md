# App roadmap: Phase 1 for every app

2026-12-11 · Planner (Irileth) with Grant. **Priority order decided by Grant 2026-12-11: Collide, Shatter, Frag, Jolt, Hoard, then Netting OS last, to connect all the prototypes together.** **Grant 2026-12-12: Distill goes after Jolt and before Hoard; Netting core's Run 1 includes the voice work (`products/netting/VOICE.md`, V1–V9).** **Grant 2026-12-12: new apps, such as Burst, are added on the end of the order. Collide and Shatter are the only apps built so far; the others are prototypes (Frag Run 1 is in progress).** Lite is parked (already built; its leftovers wait). Designer is left out of this roadmap: it is part of Design Engineering AI (DEAI) and was a fill-in run (Grant 2026-12-11). The rest is Draft (not yet approved by Grant). Numbers marked (A) are estimates from Shatter Run 1, night 1.

**Phase 1 (A)** = the app's Run 1 board done: tests pass on the cloud, reviewed, and a Windows test build (or, for Hoard, an installable phone build) Grant can try. Real-world checks on Grant's PCs come after.

## Where each app stands

| App | What it is | Phase 1 state | Tasks left (A) | Waiting on Grant |
| --- | --- | --- | --- | --- |
| Collide (1) | Snip + Markdown markup, server storage | Built (Runs 1–4b); 0.1.2 on Windows | 1: test build with `resedit` | Run 4 decisions (delayed) |
| Lite (P16), parked | Offline viewer from the prototype | Built (2026-11-17) | 0–1: test build | — |
| Shatter (2) | Multi-PC sessions, clipboard, VNC, transfer | T1–T3 done; T4 built | 8: T4–T11 | Settings values later |
| Frag (3) | Screen-reading assistant (sidebar + own app) | Brief + design; run set for 2026-12-12 | 12: T1–T12 | Design copied at the prep check |
| Distill (5, Grant 2026-12-12) | Notes and context editor; runs inside Hoard on phone and iPad | Prototype v2 (8 screens) in `products/netting/desktop/apps/distill/`; `SPEC.md` draft v5, board T1–T16 | 16 (T11 later) | — (board approved 2026-12-12) |
| Hoard (6) | Mobile app for Shatter (Android, iOS, iPadOS); hosts Distill, voice client for Netting core | `SPEC.md` + `HANDOFF.md` (PWA, board H1–H10); logo | 10 (H1–H10) | — (defaults 2026-12-12) |
| Netting OS (7, last) | Connects all the prototypes together; Netting core is its AI (all AI for every app, speech services, voice agent) | Stub `products/netting/README.md`, `VOICE.md` (V1–V9); logo: Netting web icon, black ink (draft) | V1–V9 + rest after a brief (A) | What it connects and how (after Hoard) |
| Jolt (4) | File explorer (Local/Shared), synced clipboard, picker for the other apps | Prototype (artifact v1797098099); `SPEC.md` and `HANDOFF.md` (draft board T1–T11, 2026-12-11) | 11 (A) | — (J1–J12 defaults, 2026-12-12) |
| Burst (8, end; Grant 2026-12-12) | Planner for the agents' nightly runs (week, day, month, year views) | Prototype (6 boards) in `products/netting/desktop/apps/burst/`; stub `products/burst/README.md` | 12 (B01–B12) | — |

**Total left: about 40 tasks (A)** for Collide, Shatter, Frag, Jolt and Hoard, plus briefs for Jolt, Hoard and Netting OS, and Frag's design hand-off. Netting OS is sized after its brief.

## Measured rate (Shatter Run 1, night 1, on Pro)

- All roles on Opus 5.5: each 5-hour usage window lasted **about 40 minutes** of agent work and finished **about 1.5–2 tasks**. Two windows in the night gave about 3.5 tasks (T1–T3 done, T4 built).
- Cost of that work at list API prices: about $51, so **about $15 a task** (A). This is what the subscription absorbs.
- When usage is not the limit, one task takes **20–40 minutes** of wall clock (tests first, build, review, retest), one task at a time.

## Rate by plan (A)

Night = 10:00 PM to 7:00 AM Central (9 hours, about 2 usage windows). Stretched settings (Tester and Reviewer on Sonnet 5.5) count as about 1.5 times the work per window.

| Plan | Price | Usage per 5-hour window vs Pro | Tasks per night (A) | What limits it | ~40 tasks take (A) |
| --- | --- | --- | --- | --- | --- |
| Pro (until 2026-12-11) | $20/month | 1x | 4–6 (stretched, hourly resume) | Usage: windows run out in under an hour | 8–10 nights; the weekly cap may add days |
| Max 5x | $100/month | 5x | 12–16 | Wall clock (one task at a time) | **3–4 nights** |
| Max 20x | $200/month | 20x | 25–30 with two runs in parallel (e.g. Shatter and Frag, Team A and Team B) | Wall clock and Grant's review time | **2 nights** |

Caveats: Max plans also have a weekly limit that Anthropic does not publish as a number; heavy nightly runs may hit it before the end of a week on Max 5x (A). Usage is shared with Grant's own Claude chats, so the 75% stop rule stays.

**Grant upgraded to Max 5x on 2026-12-11.** Recommendation was Max 5x. It removes usage as the bottleneck for one run a night, which is how the process is built. Max 20x pays off only if two products run side by side each night; the real limit then becomes Grant's decisions, design and Windows checks.

## Plan (with Max 5x) (A)

| Night | Run | Tasks | Needs before it starts |
| --- | --- | --- | --- |
| Fri 2026-12-11 | **Collide** test build first (T51 with `resedit`, test folder only), then **Shatter** Run 1 night 2 (already scheduled, on Pro) | Collide T51; Shatter T4–T6, T11 if usage allows | — |
| Sat 2026-12-12 | **Frag** Run 1 (scheduled) | T1–T12 | Frag design copied (8:30 PM prep check); it starts only if Shatter is finished, else Shatter continues |
| Sun 2026-12-13 | **Shatter** finish | T7–T11 | — |
| Mon 2026-12-14 | **Frag** finish | Frag leftovers | — |
| Tue 2026-12-15 | **Jolt** Run 1 | ~10 | Jolt brief (Grant, another chat) |
| after Jolt | **Distill** Run 1 (Grant 2026-12-12) | after a brief | Distill brief |
| Wed 2026-12-16 | **Hoard** Run 1 | ~9 | Hoard brief (platforms, scope, connection) |
| Thu 2026-12-17 | Catch-up: blocked items, fixes from Grant's Windows checks; Lite test build if usage remains | — | Grant's test notes |
| After the other apps | **Netting OS** Run 1, Netting core including the voice work V1–V9 (Grant 2026-12-12) | after a brief | Netting core brief |

Daytime: Grant reviews the morning report and pull requests, answers questions, and tests builds on Windows. Agents do not run in business hours (7 AM to 6 PM).

Without Max (Pro): the same order, about two to three times as many nights (to about 2026-12-28 or later).

## Questions for Grant

1. Upgrade to Max 5x, Max 20x, or stay on Pro?
2. What is Jolt, and is it in Phase 1?
3. Hoard's platforms and first-version scope (`products/hoard/README.md`).
4. Is "Phase 1" as defined above right (board done + test build), or should it include your Windows checks passing?
