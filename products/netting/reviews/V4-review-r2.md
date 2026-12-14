# V4 review r2 (Farengar, Reviewer Team A)

2026-12-14 · Branch `netting/V4-live-pipeline` @ `69da15b8` (includes the V3 merge).

**Verdict: PASS. B1-B3 are closed; no V2 r2 security regression.**

Clean worktree: `pnpm test` 1472 passed, 16 todo; `pnpm build` green; `pnpm test:speech` 276 passed.

## r1 blockers
- **B1 closed.** `speech/netting_speech/voice.py` adds `POST /voice/sessions`, `/answer`, `/mode`, `/end` and `GET /voice/sessions/{id}`, registered in `create_app(voice=...)`. Each session is one transport from an injected `transport_factory` plus one `Pipeline`. Bodies are validated and ids are UUID-checked (404 otherwise). A factory failure gives 503 `voice_unavailable` with no internals and no leaked session. `end_all` runs in lifespan shutdown, and peer hang-up and `end` are idempotent (tested). Pipecat is lazy and an import test covers it. `test_e2e_session_returns_captions_and_audio_then_ends_clean` drives create, answer, speech, final user and agent captions, audio out, then end. It also covers two isolated sessions and the real `CoreLlm` against a loopback core stub.
- **B2 closed.** `CoreLlm(base_url, token)` accepts only `http://<loopback IP literal>[:port]` (127.0.0.0/8 and `::1`; hostnames, other hosts and bracket mismatches raise `ValueError` at construction). It posts HTTP/1.1 over an asyncio stream: no HTTP library, no redirects (tested), body streamed incrementally with an incremental UTF-8 decoder. Errors are generic (`core answered 503`), `repr` is `CoreLlm()`, and tests assert that no log, exception or caplog text holds the token, history or text. Cancelling the consumer or the task runs `aclose`, which closes the writer (tests). The token is a constructor argument (env or config supplies it; not argv).
- **B3 closed.** `QueuedTts` has 7 tests: TTS priority and order, TTS before a queued batch job, exception reaches the consumer and the queue survives, `aclose` and task cancel free the slot within one chunk, a cancelled stream does not starve the next, and the V3 cancel token is passed and set (this test now passes; it is not xfail-masked). Barge-in sets the token, so a queued chunk is cancelled before it runs and the adapter stops after the chunk in flight.

## Planner's mapping
Core's public answer is V8 `WebrtcAnswer` `{ webrtcAnswer: { type: "answer", sdp } }`, validated in `core/src/voice/sessions.ts`. `adapters/speech.ts` relays only `{ sdp }` to the service, and create uses internal `kind: "talkthrough"`. The two sides agree and both are tested.

## V2 r2 security after the V3 merge
Still present in `adapters/convert.py`: ffmpeg `-protocol_whitelist file,pipe`, a demuxer whitelist (`-f DEMUXERS[fmt]`), `-t` 4 h, `-fs` and a `MAX_OUT_BYTES` cap checked on the file and again in memory, stdin input, stderr discarded. `app.py` now rejects over 500 MB by Content-Length, by file size and while streaming, before conversion. `test_jobs_r2` and `transcribe-r2` pass.

## Nits (non-blocking)
1. `GET /voice/sessions/{id}` returns static `currentIssueId: null`, `answered: []`, `deferred: []`; real values arrive with V6.
2. The e2e CoreLlm assertion ends in `or "doors" in ...`, so it is weak. Tighten to equality.
3. The real host path (models and `CoreLlm` supplied to `create_app(voice=...)`) gives 503 until wired; it is a `TESTER-NOTES` host check, and the token still needs issuing (device/app token with scope `ai`).
4. Carry-over from r1, still open: core `sessions` map is never pruned, and sessions never answered are not timed out.

## For Grant
Nothing is blocked. Only the scope-`ai` token for the speech service needs your issuing decision at host setup.
