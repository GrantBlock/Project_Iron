# Frag — Tester notes (checks for Grant on Windows)

Lydia (Tester) and the Planner add a line for every check the cloud cannot run. Grant ticks them on his PCs.

## From T2–T3 (2026-12-11)
- [ ] A real minimize shows the Frag circle; Take shot hides Frag for the shot; the circle never appears in a shot; with several monitors the right screen is taken.

## Engine (T4, R2)
- [ ] Claude Code CLI signed in on each PC; `claude auth status` reports the login as T4 expects (ISSUES 3).
- [ ] Spike R2: `claude -p` reads a PNG path on Windows (path inside `%APPDATA%\Frag\Local\captures\`), answers in ≤ 10 s for a typical shot.
- [ ] With the CLI signed out, Frag hides Send and says why.
- [ ] Windows `claude.cmd` (ISSUES 4): with Claude Code installed by npm (only `claude.cmd` on PATH) the status bar says `Engine: Claude (this PC)` and a question about a shot answers; a 60 s timeout leaves no `claude`/`node` process behind in Task Manager; with "Claude Code path" set to claude.exe it also works.
