# Frag — Run 1 Handoff (`frag/run`)

- **Start:** 2026-12-12 18:48Z (12:48 PM Central) · Planner (Irileth), daytime run on Grant's go-ahead (his 5-hour usage window resets at 1:40 PM Central).
- **Stop starting new tasks:** 8:30 AM Central 2026-12-13 (14:30Z); finish by 9:00 AM (15:00Z). At a usage limit: park, push, resume.
- **Merged into `frag/run` at start:** `origin/claude/adoring-wright-79r8pk` (Grant's 2026-12-12 decisions; includes `claude/happy-edison-u0x6j8` and `claude/wizardly-mccarthy-8aivw6`) and `origin/shatter/run`. Conflicts in `START.md` and `docs/agentic-dev-plan.md` kept both sides. Push check passed (afdf189).
- **Kept:** T1–T3 built with Grant on 2026-12-11 (scaffold, Frag circle, sessions). Baseline: Vitest 95/95.
- **Loop:** `SPEC.md` "Task loop": Lydia (Tester, Sonnet) tests first → Hrongar (Coder, Opus 5.5) builds → Farengar (Reviewer, Sonnet) reviews → Lydia retests. One task branch each (`frag/T<n>-<slug>`), squash-merged into `frag/run` by the Planner. No real Claude Code CLI calls, no Windows builds.

## Board

| ID | Task | Result |
| --- | --- | --- |
| T1 | Scaffold, chat in the right panel | Done 2026-12-11 (Grant's session) |
| T2 | The Frag circle | Done 2026-12-11 (Grant's session) |
| T3 | Sessions: shots in the viewing area | Done 2026-12-11 (Grant's session) |
| T4 | Engine adapter: Netting core stub + direct Claude (CLI); AI hidden when neither | Done (19:07Z, 1:07 PM Central): Vitest 195, e2e 11, Electron 11, lint/build clean; review 1 round (7 fixes: realpath containment, disallowed tools, kill escalation, Windows `.cmd`, status race, status reuse; nits); ISSUES 3–5. Note: the first Electron run ran the box's real `claude auth status` (status check only, no prompt) for non-T4 tests; e2e launches now get a nonexistent program unless `FRAG_CLAUDE_BIN` is set, re-checked with a spy |
| T5 | Prompt builder, packs (Frag standard, Thud; Batter, Quiver off) | Done (19:16Z, 13:16 Central): Vitest 242, e2e 11, Electron 11, lint/build clean; review 1 round (pack fields flattened and capped, placeholders not sent, history and question quoted, rules reminder, no fallback pack); ISSUES 6 (packs bundled), 7–8 (test conflicts kept as tested, Grant to decide) |
| T6 | Ask panel: subjects, structured answer (seen/assumed), reuse shot, Local/Shared threads | Done (19:41Z, 13:41 Central): Vitest 333, e2e 15, Electron 14, lint/build clean; `packages/scope/` (Local part); review 1 round (save caps, list/save race, text-only share keeps Local shot refs, saved only after success, modal dialog focus, nits); ISSUES 9 (closed threads kept on disk, not restored), 10 (thread keeps first owner PC). **For Grant:** Lydia updated existing tests for the tab badge (`Shell.test.tsx` tab titles via `.tn`, `ChatPanel.test.tsx` first 3 engine args, `circle.spec.ts` `/^Session 1/`, `launch.ts` home/keep options); Planner accepted them |
| T7 | Standalone viewing area (files, web pages) + Shared host sync on 3700 | Done (20:20Z, 14:20 Central): Vitest 433, e2e 15, Electron 16, lint/build clean; Open file / Open web page, `window.frag.view.capture` (own window only), `packages/scope` host server, client, sync, merge, atomic store; `docs/LOCAL-SHARED.md` (Draft); review 1 round (12 fixes: shared ids, dismissed threads, stop/discard races, atomic writes, Host-header check, throttle, body cap, capture lockdown, backoff, file names only, password rules); ISSUES 11–14 (host binds 127.0.0.1 in Run 1; live two-PC chat and incremental sync are Run 2) |
| T8 | Host API + Collide adapter (Shatter adapter if `shatter/run` allows) | **T8a done** (21:00Z, 15:00 Central): `packages/frag/` (Host API 1.0, FragPanel, engine/prompt/packs moved with re-exports), Collide adapter (Frag button under New file, docked panel, captures Collide's viewing area only, `electron/frag-main.cjs`, pinned 0.1.0); Frag unit 465, e2e 15, Electron 16; Collide unit 701 (baseline 655), browser e2e 119 pass / 2 pre-existing `headerT50` fails, Electron 36 / 0 fail, lint the same 11 pre-existing errors; review 1 round (first build broke Collide's `markups.test.ts:157`, fixed by moving the wiring out of `main.cjs`); ISSUES 15–16. **T8b (Shatter)**: next |
| T9 | Threads per document, pin capture, 7-day retention | |
| T10 | Character picker | |
| T11 | Settings: engine, hotkey, retention, save location | |
| T12 | Linux test builds, full suites | |
