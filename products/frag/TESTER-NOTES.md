# Frag — Tester notes (checks for Grant on Windows)

Lydia (Tester) and the Planner add a line for every check the cloud cannot run. Grant ticks them on his PCs.

## From T2–T3 (2026-12-11)
- [ ] A real minimize shows the Frag circle; Take shot hides Frag for the shot; the circle never appears in a shot; with several monitors the right screen is taken.

## Engine (T4, R2)
- [ ] Claude Code CLI signed in on each PC; `claude auth status` reports the login as T4 expects (ISSUES 3).
- [ ] Spike R2: `claude -p` reads a PNG path on Windows (path inside `%APPDATA%\Frag\Local\captures\`), answers in ≤ 10 s for a typical shot.
- [ ] With the CLI signed out, Frag hides Send and says why.
