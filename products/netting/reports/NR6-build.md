# NR6 build report (Hrongar, Coder)

Branch `netting/NR6-core-speech-followups`. Tests unchanged.

## Results
- `pnpm vitest run`: 1981 passed, 4 failed (all NR6-8, see below). NR6: 16/20.
- `pnpm -r run build`: green.
- Speech pytest: 359 passed (NR6: 6/6).

## Done
1. nosniff + `Content-Disposition: attachment` on `fs/file` (devices/registry.ts) and `/pins/{id}/blob` (clips/clips.ts).
2. `httpHeadscale({ baseUrl, apiKey, timeoutMs? })`, `HEADSCALE_TIMEOUT_MS = 2000` (adapters/headscale.ts). One timer covers headers and body; errors say "headscale ... timed out", never key or URL. `listNodes` maps `nodes[]` to `{ id, online, lastSeen, tags (forcedTags + validTags) }` (A). Not wired into main.ts (ISSUES 43).
3. Heartbeat limit `HEARTBEAT_MIN_INTERVAL_MS = 5000` per device (core clock), extra gets `{ type: "error", code: "rate_limited", status: 429 }`; prune at most every `REPORT_PRUNE_EVERY_MS = 10 min`.
4. Speech `--host localhost` hands uvicorn `127.0.0.1`.
5. `httpSpeech(baseUrl, { timeoutMs, maxResponseBytes })`, defaults `SPEECH_TIMEOUT_MS = 30000`, `SPEECH_MAX_RESPONSE_BYTES = 16 MiB`; one request helper with AbortSignal over the body read and a streamed cap.
6. `POST /tts` body cap `TTS_BODY_CAP = 16 KiB`: declared length checked unread, streamed read stops at the cap.
7. `createVoiceSessions` returns `size()` and `sweep()`; unanswered for 10 min (`VOICE_UNANSWERED_TIMEOUT_MS`) is ended on speech, marked ended, dropped; sweep on every create; `/end` drops the session from memory. Exception: a call whose PendingWrites are still unwritten stays in memory so a later `/end` can flush them (needed by `voice/agent/r2.test.ts`, V6 r2 B1).
9. `firstRun.complete()` sets `done` only after the marker write.

## Open: item 8 (V6 retry), test conflict
Retrying a non-412 failure once (2 attempts) makes NR6-8 pass but breaks 5 existing tests that pin "one failure = down": `voice/agent/writes.test.ts` (PendingWrite holds ... `failNext = 1`; flush() retries ... `failNext = 2`, both modes) and `voice/agent/modes.test.ts` (switching while a write is pending, `failNext = 1`). The two contracts cannot both hold. Code left as is (old suites green). Lydia: update those tests (e.g. `failNext = 2` / `4`) to the 2-attempt contract, then the change in `attemptWrite` is ~5 lines (track the last error, `continue` on any failure, return "down" or "conflict" after the loop).

## item 8
Planner decision: contract wins (ISSUES row 64; Lydia updated `writes.test.ts` and `modes.test.ts`). `attemptWrite` (core/src/voice/agent.ts) now retries any store failure once (2 attempts) in the same turn; the last failure decides the result: 412 -> "conflict", anything else -> "down". No test edits.
- `pnpm vitest run`: 1987 passed, 0 failed, 16 todo. NR6-8 4/4.
- `pnpm -r run build`: green.

## Retest (Lydia, Tester Team A, branch `nr6-rt`)
- `pnpm vitest run` x2: 1987 passed, 16 todo, 0 failed, both runs (110 files passed, 1 skipped).
- `pnpm -r run build`: green.
- Speech pytest x2: 359 passed, both runs.
- Verdict: PASS. Review r1 nits recorded in `TESTER-NOTES.md`, "Known follow-ups (Run 2)" (NR6-a to NR6-d).
