# Current Issues

Updated 2026-11-19 · Grant Block. Open problems and decisions waiting on Grant. Close an item by moving it to Resolved with the date. Progress lives in `docs/progress-tracker.md`.

## Waiting on Grant (decisions and approvals)

| # | Item | What's needed | Link |
| --- | --- | --- | --- |
| 1 | Morning report draft | Review and approve `docs/morning-report.md`; then it becomes the "Morning report" section of `agents/tester.md` | `docs/morning-report.md` |
| 2 | Phone notification (option A) | Yes or no to a 6:30am phone notification alongside the issue #2 comment | Plan, open question 1 |
| 3 | Business hours | Confirm 7am to 6pm Central | Plan, open question 2 |
| 4 | Usage billing | Are Claude Code sessions on a subscription or an API key? Decides the usage backstop | Plan, open question 3 |
| 5 | Agent Chat branch | `claude/intelligent-brown-2hlzyu` has 5 Agent Chat commits since PR #1 (0.3.3 to the icons). Open a pull request into `development`? | Branch |
| 6 | `snip-markup/run-1` branch | Separate app (Collide spec, design system, mockups). Not merged into the Agent Chat branch; decide where it merges and when | Branch |
| 7 | Setup steps 1 to 9 | None started; step 1 (prototype review and feature specs) comes first | Plan, Setup steps |
| 8 | Collide Run 4b start | Scheduled tasks made from a Claude session cannot push to this repository (two delivery tests on 2026-11-20 failed: 403 on push, no `add_repo` tool, no GitHub tools). So tonight's run starts a different way, as the earlier runs did: a scheduled wake (`trig_01RMBQshoYKfJFGySVNEZdRC`, 1:00 AM Central 2026-11-20) into the planning session `session_01EJCU4JcaTS5zG6WmEvmhQX`, which starts the run session with the repository attached, in the Project_Iron environment, on Opus 5.5, and checks that it started. Needs that planning session to stay reachable. The scheduled-task route (`trig_01UShuroskSvc3f4d4PndEZP`) is disabled. A routine created in the claude.ai routines UI with `GrantBlock/Project_Iron` as a source and GitHub attached would also work. Also disable the leftover `trig_016GPySqk8hjYmx2zvbcVavr` (next fire 2027-11-17) | `products/collide/tickets/T48.md` to `T52.md` |
| 14 | Shatter Run 1 | Tonight 10:00 PM Central (session 2 at 3:00 AM). D9, D27 to D29 and D34 decided (recommended defaults). Still placeholders: host PC, tailnet names, Collide folders and the other START.md "What Grant still needs to provide" items | `products/shatter/RUN.md` |
| 15 | Frag Run 1 (night of 2026-12-12, moved from 12-11) | Starts only if the design is in and Shatter Run 1 has finished. By 8:30 PM 2026-12-12: the Frag design (canvas link or files), `Agent_Profile_Setup.md`, answers to D1–D25 and Shatter D31–D32 or "use the defaults". Prep check, start and session 2 are wakes into planning session `session_01EJCU4FvVP7FETurPp7d9e8` (keep it reachable) | `products/frag/RUN.md` |
| 12 | Collide Run 4 decisions | ISSUES 50 (autosave first save only), 52 (Markdown Export removed; header Copy and Save as), 53 (three reference specs click the old toolbar: update them or keep), 54 (added snips keep their own pixel size) | `products/collide/ISSUES.md` |
| 9 | Collide Windows checks | Run `TESTER-NOTES.md` "Run 2+3 (Electron)" items 1 to 12 on Collide 0.1.1, and "Run 4" after the run | `products/collide/TESTER-NOTES.md` |
| 10 | Collide decisions still owed | The groups in section 2 of the improvement plan that Run 4 does not cover (ISSUES 3 without Undo, 4, 5, 8, 9, 11 to 13, 21, 24, 33 to 36, 39 to 43); and ISSUES 44 to 47 (Run 4 assumptions) | `docs/collide-improvement-plan.md` |
| 11 | Lite branches | `claude/practical-newton-utto9s` (brief) is merged into the session branch; `lite/run` and `task/L*` are not. Merge them, and when does the Lite run start? | Plan, 2026-11-17 lines |
| 13 | Designer run (1:00 AM 2026-12-10) | Starts through a wake into planning session `session_01EJCU4GMtboyVkH3GbC3kBU` (keep it reachable). For the real Meshy client (D06b): allow `api.meshy.ai` and `docs.meshy.ai` in the Project_Iron environment and add a Meshy key (Pro plan). Tester model and the app's Anthropic key still open | `products/designer/RUN.md` |

## Agent Chat (known problems)

| # | Problem | Impact | Next step |
| --- | --- | --- | --- |
| 1 | Server PC firewall: allowing port 3500 needs an admin PowerShell | Other computers can't connect until it's allowed | Run the firewall command as administrator (README) |
| 2 | Second computer not yet on the current build or in "Connect to another computer" mode | It runs its own separate chat | Install the latest build there and connect it to the server PC |
| 3 | Agent picture (Lydia) is in the source but not in the installed 0.3.5 | Lydia still shows initials | Next approved build, then Menu → Projects → Choose picture |
| 4 | The `.exe` file's own icon in File Explorer is the default Electron icon (`signAndEditExecutable` is off) | Cosmetic | Try enabling it in the next approved build |
| 5 | Windows-only behavior not tested by Claude (builds are checked on Linux): GitHub polling on the work PC's network, tray icons, window size lock | Possible surprises on first run | Grant checks after each build |
| 6 | GitHub polling is unauthenticated (60 requests per hour per IP) | Fine at one check every 5 minutes; a token is needed only for private repos or many projects | Add `githubToken` to `config.json` if it ever hits the limit |

## Resolved

| Date | Item |
| --- | --- |
| 2026-11-14 | Lydia's 2026-11-14 run report (sign-off style, no "Nightly report" line) was skipped by Agent Chat: the app now accepts both styles and re-reads skipped comments once after updating |
| 2026-11-13 | Collide icon was added to Agent Chat by mistake: reverted; Agent Chat keeps the 0.3.5 icons |
| 2026-11-13 | Cloud sessions can't reach the PC over Tailscale: reports now go through GitHub issue #2 and Agent Chat pulls them in |
| 2026-11-13 | `claude` CLI not found: installed the standalone CLI and added it to PATH; AI replies on |
| 2026-11-13 | Agent Chat on Windows couldn't start `claude.cmd`: launch through a shell on Windows |
| 2026-11-13 | Two computers each ran their own chat: one server PC; others use "Connect to another computer" |
| 2026-11-13 | Open menu showed the chat through the banner gaps: menu panel slides under the banner (0.3.4) |
