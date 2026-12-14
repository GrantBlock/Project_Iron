# H12 review r2 — Farengar (Reviewer, Team A), 2026-12-14

Diff 14c80f2..HEAD for `products/hoard` (bcf0acb, b76f57a, `src/talk/store-r1.test.ts`; H13 merge content ignored). `pnpm lint` 0 problems, `pnpm test` 325/325. e2e not re-run (per brief).

**Verdict: PASS**

## r1 items
1. Hot mic (blocker): fixed twice over. `startTalk` calls `release(r)` + `transport.close()` when `getMic` resolves after End/Back; the real transport sets `closed` in `close()` and `getMic` stops a stream granted afterwards (throws AbortError, caught, no state change as the run is over). `connect` also refuses once closed. Covered by `store-r1.test.ts`.
2. Failed start: the catch now calls `release(r)` (mic, peer connection, `/end` if a session exists). Fixed.
3. Host lost: `watchHost` (connection leaves online/relayed/unknown, browser offline) and `transport.onError` (peer connection failed/disconnected) end the run, release the mic, show state `lost` with a notice; End leaves. Fixed.

`release` is idempotent, posts `/end` once, and every awaited step checks `mine()`.

## Deferred nits (no action needed now)
- `window.__hoardVoiceTransport` in production builds: logged in ISSUES 52 (7) for Planner/Grant.
- `disconnected` on a peer connection is often transient (ICE); ending at once is the safe choice for a mic, but Grant may prefer a short grace period.
- No `pagehide`/`visibilitychange` mute (not required).
- Redundant second `transport.close()` in the late-mic branch (harmless).

Farengar
