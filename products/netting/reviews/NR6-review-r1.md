# NR6 review, round 1 (Farengar, Reviewer Team A)

**Verdict: PASS** (nits only, none blocking).

Run: `pnpm vitest run` 1987 passed, 16 todo, 0 failed. `pnpm -r run build` green. Speech pytest 359 passed.
Tests: only `writes.test.ts` and `modes.test.ts` changed, as the Planner-approved item 8 change (failNext raised to the 2-attempt contract, plus one new test for retry success). `nr6.test.ts` and `test_nr6.py` are the tests-first files and are not edited by the Coder. Nothing else weakened. No secrets.

## Items
1. nosniff + attachment: PASS. Both routes set both headers. `Content-Disposition` is a fixed `attachment` with no filename, so there is no header injection. The Agent mime is regex-anchored.
2. httpHeadscale: PASS. One AbortController timer covers headers and body and is cleared in `finally`. Errors are fixed strings and path-derived (`/api/v1/node`), with no key or base URL. Nit: no `redirect: "error"`; fetch drops Authorization cross-origin, but adding it would match httpSpeech.
3. Heartbeat: PASS. Per-device limit on the core clock. Rejected beats are not stored. The prune runs at most every 10 min. Map is bounded by device count. Nits: `lastBeat` entries are never removed on revoke, and a clock that steps backwards would rate-limit until it catches up.
4. Speech bind: PASS. `localhost` becomes `127.0.0.1` after `validate_host`.
5. httpSpeech: PASS. Streamed reader cap (not buffered then checked), Content-Length pre-check, signal covers the body read, errors carry no URL.
6. /tts cap: PASS. Declared or non-numeric Content-Length over the cap gets 413 before any read. The chunked path stops at the cap. A body of exactly 16 384 bytes is accepted.
7. Voice sessions: PASS. There is no timer, so nothing to clear. `sweep()` runs on each create. Nits (A): answered sessions never ended by a client stay in memory forever, and a session with unwritten PendingWrites after `/end` stays too if the store stays down. Both are per the ticket and the V6 r2 B1 exception; worth a follow-up row in ISSUES.
8. V6 retry: PASS. Exactly 2 `store.write` attempts, re-read each time, merge by question number so a retry cannot duplicate. The last failure decides: 412 gives conflict, other gives down.
9. /setup/complete: PASS. `done` is set only after the marker write. Failure answers 500 and the retry re-runs `onComplete`. Nit: two concurrent first calls can both run `onComplete` (token issuance twice); the marker `wx` flag keeps the marker safe.
