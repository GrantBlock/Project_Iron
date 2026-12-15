# NR2 review r2 (Farengar, Reviewer Team A)

Branch `netting/NR2-speech-token`, r2 commit 6a3c6ea3 (diff since e864a4b7). **PASS**, two nits, nothing blocking.

Runs: `pnpm vitest run` 1928 passed, 16 todo, 0 failed; `pnpm -r run build` clean; speech pytest 298 passed. No existing test edited (`core/test/nr2-r2.test.ts` is new, 25 tests).

## POST /setup/complete
- Gating is the socket address only (`req.socket.remoteAddress` in {127.0.0.1, ::1, ::ffff:127.0.0.1}); `trustProxy: false`, headers never read for it. Route exists only when `--first-run` is set and `onComplete` is wired; otherwise 404 (tested).
- Reachability: the three binds are 127.0.0.1:443, tailnet-IP:443 and 127.0.0.1:3800. Tailnet peers (including the host calling its own tailnet IP) show a non-loopback source address, so they get 404. The 127.0.0.1:3800 plain-HTTP bind is loopback by construction and is meant to be reachable by local processes. Real-socket test passes.
- Local proxy: a reverse proxy on the host forwarding to loopback would make every client look loopback. Nothing in `install/` ships one (checked), so no hole today. Worth one line in the guide: do not put a local proxy in front of core while `--first-run` is on. Any local process (for example netting-speech) can call it, but it can only finish setup, and only once an admin exists.
- Browser on the host: JSON content type required (415 otherwise), and a cross-site fetch with that type needs a CORS preflight that core never grants. The host guard (421 on foreign Host) also stops DNS rebinding. Form posts cannot trigger it.
- 409 `no_admin` writes nothing (no token, no marker). Repeat while done is 200 and writes nothing. Errors are 500 `setup_failed` without paths or token, logging only the errno code. Marker is written after the token (`completeSetup`: token, then `firstRun.complete()`).

## Service device matching
Match is kind `host` + owner = oldest admin + `capabilities` exactly `["netting-service:speech"]`, live only. The marker is set only by core's `insertDevice`; pairing inserts `[]`, and the agent capability enum (separate `device_agent` table) cannot carry it. A renamed admin device or a member's device named `speech` is untouched; a renamed service device is still found. Tests cover all three.

## Token path
`..` segments (either separator) and NUL are refused for absolute and relative paths. Relative-under-data-dir is kept because the r1 test requires it (A, Planner's call, as the build report says).

## Nits (not must-fix)
1. `firstRun.complete()` sets `done = true` before the marker write. If the marker write fails after the token was issued, the route returns 500, but a retry in the same process then returns 200 `{ok:true}` with no marker on disk (and `/setup` stays 404 until restart). Set `done` after the write succeeds.
2. Marker capability string shows in the device list for the service device when it has no agent row; harmless, but the UI should not treat it as a user capability.

Known open (Planner tracks): nothing in production creates the first admin, so `/setup/complete` is 409 on a fresh install.
