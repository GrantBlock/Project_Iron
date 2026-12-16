# Current Issues

Updated 2026-11-19 · Grant Block. Open problems and decisions waiting on Grant. Close an item by moving it to Resolved with the date. Progress lives in `docs/progress-tracker.md`.

## Waiting on Grant (decisions and approvals)

| # | Item | What's needed | Link |
| --- | --- | --- | --- |
| 7 | Setup steps 1 to 9 | None started. Explained to Grant 2026-12-11; waiting on which to start | Plan, Setup steps |
| 14 | Shatter Run 1 night 2 | 2026-12-11 10:00 PM Central with stretched usage and hourly resume checks; `resedit` approved for the Windows test build; Grant's inputs become Settings fields (auto-filled where Shatter can find them) | `products/shatter/RUN.md` |
| 15 | Frag Run 1 (night of 2026-12-12, moved from 12-11) | Starts only if the design is in and Shatter Run 1 has finished. By 8:30 PM 2026-12-12: the Frag design (canvas link or files), `Agent_Profile_Setup.md`, answers to D1–D25 and Shatter D31–D32 or "use the defaults". Prep check, start and session 2 are wakes into planning session `session_01EJCU4FvVP7FETurPp7d9e8` (keep it reachable) | `products/frag/RUN.md` |
| 16 | Team A scheduled tasks | Farengar 12:47 AM and Lydia 4:44 AM paused for 2026-12-11 night; Hrongar tasks off (Fable needed credits). They cannot push from a scheduled task; making them work needs routines created in claude.ai with the repository as a source, or wakes into a planning session (Grant 2026-12-11: correct them) | `agents/teams.md` |
| 17 | Delayed by Grant 2026-12-11 | 3D viewer: reconcile Ollama with D7 and D12 | 3D viewer session |
| 12 | Collide Run 4 decisions (delayed by Grant 2026-12-11) | ISSUES 50 (autosave first save only), 52 (Markdown Export removed; header Copy and Save as), 53 (three reference specs click the old toolbar: update them or keep), 54 (added snips keep their own pixel size) | `products/collide/ISSUES.md` |
| 9 | Windows checks: Collide, Shatter, Frag | 2026-12-12: all three launch on Windows and Grant is testing them. Findings go to each app's `TESTER-NOTES.md`; Shatter feedback goes to `products/shatter/RUN2.md` S9 (other chat) | `products/*/TESTER-NOTES.md` |
| 10 | Collide decisions still owed (delayed by Grant 2026-12-11) | The groups in section 2 of the improvement plan that Run 4 does not cover (ISSUES 3 without Undo, 4, 5, 8, 9, 11 to 13, 21, 24, 33 to 36, 39 to 43); and ISSUES 44 to 47 (Run 4 assumptions) | `docs/collide-improvement-plan.md` |
| 13 | Designer (Meshy held) | Grant 2026-12-11: yes to PR #11 / issue #2 questions 1–6 except Meshy; hold Meshy (domains, key, Pro plan) until it is really needed | PR #11 |

## Feedback for the team (Grant 2026-12-16)

Logged only; no code changed. Each item goes into the app's next run or a build-fix task.

| # | Feedback | Affects | Fix (not started) |
| --- | --- | --- | --- |
| F1 | **`pnpm setup` does not run the app's `setup` script.** `setup` is one of pnpm's own commands, so it changes pnpm's settings instead. Grant tried it and confirmed. Builds are not affected: `pnpm build` installs the shared packages itself | Jolt and Shatter: `app/package.json` `setup` script; docs that say `pnpm setup` (`products/jolt/app/CLAUDE.md`, `products/shatter/app/CLAUDE.md`, Jolt ISSUES 36, Shatter ISSUES 39) | Docs say **`pnpm run setup`** |
| F2 | **Wine is still needed for Windows builds on Linux** in Burst, Frag and Collide: they still have `win.signAndEditExecutable: true`. Distill is already fixed (also Jolt, Shatter, Lite) | `products/burst/app/package.json`, `products/frag/app/package.json`, `products/collide/app/package.json` | Switch to `signAndEditExecutable: false` plus the `resedit` `afterPack` step, as in Distill (decided for Windows builds 2026-12-11) |
| F3 | **Burst has no portable build.** Its Windows target is `nsis` only | `products/burst/app/package.json` | Add a portable `.exe` target like the other apps (A) |
| F4 | **`main` is still from 2026-11-13.** All current code is on `development` | Anyone building or reading from `main` | Build and read from `development`; `main` stays for live releases only (CLAUDE.md). Grant decides when to release |

## Agent Chat (known problems)

| # | Problem | Impact | Next step |
| --- | --- | --- | --- |

## Resolved

| Date | Item |
| --- | --- |
| 2026-12-11 | Morning report format (`docs/morning-report.md`) approved (Grant) |
| 2026-12-11 | Phone notification: no (Grant) |
| 2026-12-11 | Business hours confirmed: 7am to 6pm Central (Grant) |
| 2026-12-11 | Usage billing: Claude Pro subscription (Grant) |
| 2026-12-11 | Agent Chat branch: Grant does not use Agent Chat; no pull request (Grant) |
| 2026-12-11 | `snip-markup/run-1`: already contained in the session branches (Collide run 1, Tauri era, superseded by Collide); nothing to merge |
| 2026-12-11 | Collide Run 4b start: run finished 2026-11-20 (PR #10); row out of date |
| 2026-12-11 | Lite branches: `lite/run` is already contained in the session branches (Lite run done 2026-11-17); the `task/L*` branches were squash-integrated through it (Grant: yes) |
| 2026-11-14 | Lydia's 2026-11-14 run report (sign-off style, no "Nightly report" line) was skipped by Agent Chat: the app now accepts both styles and re-reads skipped comments once after updating |
| 2026-11-13 | Collide icon was added to Agent Chat by mistake: reverted; Agent Chat keeps the 0.3.5 icons |
| 2026-11-13 | Cloud sessions can't reach the PC over Tailscale: reports now go through GitHub issue #2 and Agent Chat pulls them in |
| 2026-11-13 | `claude` CLI not found: installed the standalone CLI and added it to PATH; AI replies on |
| 2026-11-13 | Agent Chat on Windows couldn't start `claude.cmd`: launch through a shell on Windows |
| 2026-11-13 | Two computers each ran their own chat: one server PC; others use "Connect to another computer" |
| 2026-11-13 | Open menu showed the chat through the banner gaps: menu panel slides under the banner (0.3.4) |
