# Frag — Current Issues

Things blocking progress or needing Grant's input. Whoever hits one adds a row; never delete a row, mark it Resolved with how. (A) rows are assumptions the run uses until Grant answers.

| # | Raised by | Task | What's blocking or assumed | Status |
| --- | --- | --- | --- | --- |
| 1 | Planner (Irileth) | all | Placeholders for START.md "What Grant still needs to provide": Frag's tailnet host `[host-pc]`, Netting host address `[netting-host]` (empty, so Netting core is never reachable in Run 1), 10–20 real test screenshots (made-up sample screens instead), the test plan, Claude Code CLI signed in on each PC. `Agent_Profile_Setup.md` is not in the repository, so Thud's personality, motto and art are `[placeholder]`. Grant: supply them when ready. | Open (A) |
| 2 | Planner (Irileth) | all | Board mapping (A): Grant's T1–T3 (2026-12-11) replaced START.md's T1–T3; the unbuilt parts move: Local/Shared stores and host sync → T6 (Local, Share/Make local) and T7 (host on 3700, Connected sync, offline queue), Host API → T8, 7-day retention → T9. Grant: confirm. | Open (A) |
| 3 | Planner (Irileth) | T4 | Engine contract (A): Netting core `GET /v1/health` and Draft `POST /v1/ai/run { action: "frag.ask", input, stream }` on Settings `nettingHost`; direct Claude = Claude Code CLI on PATH or Settings `claudePath`, "connected" = `claude auth status` reports a login; call `claude -p --output-format json`, image path inside the capture folder, read-only, 60 s timeout; answer JSON `{ answer, seen[], assumed[] }`. Grant: confirm or change when Netting core is specified. | Open (A) |
