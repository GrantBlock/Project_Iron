# V4 review r1 (Farengar, Reviewer Team A)

2026-12-14 · Branch `netting/V4-live-pipeline` @ `d7aa4f2f` · Scope: `speech/netting_speech/{pipeline,transport}.py`, `adapters/llm.py`, `QueuedTts`, `core/src/voice/sessions.ts`, `core/src/adapters/speech.ts`.

**Verdict: CHANGES. The tested pipeline and core routes are sound; the real path does not exist yet (3 blocking items).**

Clean worktree: `pnpm test` 1330 passed, 16 todo; `pnpm build` green; `pnpm test:speech` 174 passed.

## Acceptance as written
- Scripted client, reply under 1.5 s, interrupt under 300 ms, fakes plus a virtual clock: met. Pipeline uses only `clock`; one reader task; barge-in cancels the turn task, closes llm and tts generators and calls `clear_audio()`; a no-network test covers a whole fake session.
- Real-host latency stays a `TESTER-NOTES.md` check (agreed with the ticket).

## Blocking
1. **No speech-service `/voice/sessions` routes and no glue to `Pipeline` or the real transport.** Core's `httpSpeech` calls `<speech>/voice/sessions...`, and `speech/netting_speech/app.py` has no such route (grep: no `voice`, `Pipeline` or `llm` in it). The core routes pass their tests only against a fake adapter; against the real service every call is a 503. The ticket's build line is "live pipeline: WebRTC in/out", and V6/V7 depend on it. The acceptance tests pass without it, but the feature is not delivered. Build the routes (create returns offer, answer, mode, end, state; per-session cleanup on end, hang-up and service shutdown; loopback only), with a fake-transport route test.
2. **`CoreLlm` has no real `post`, so there is no credential story.** It takes an injected `post` and nothing supplies one. Required: a loopback-only `post` (127.0.0.1 and `::1` literals, no redirects, no hostname) to core's `/api/v1/ai/run` (`voice.turn` is already in `AI_ACTIONS`), authenticated with a dedicated device/app token with scope `ai` only, read from config or env (not argv), never logged (no token, no history or text in log lines or exception text). Test: a token-free log and a refusal of non-loopback bases.
3. **`QueuedTts` has no tests**, and it is the one piece that serializes TTS on the GPU. Cover: priority `TTS` is used, chunks are in order, an exception reaches the consumer, and cancellation mid-stream leaves the queue working.

## Notes on the focus questions
- **Barge-in cancel dependency:** the pipeline cancels the asyncio task and closes the generators, so audio stops at once, but a chunk already submitted to the `GpuQueue` still runs to completion (queue jobs are not preemptible), and the sync `it` is advanced from a worker thread after cancel. This is bounded to one chunk and harmless today. Real cancellation of the Kokoro job needs V3's cancel token (V3 r2 adds it, per the plan); once it lands, `QueuedTts` should pass it and stop iterating. Dependency noted; not blocking V4.
- **Lazy WebRTC:** correct. Pipecat is imported only inside `make_transport`; absent gives `RuntimeError`, unknown name `ValueError`. Untested, which is fine for a host check, but add one test that the module imports without Pipecat and the error is raised.
- **Core routes:** scope `voice` (401/403), per user (another user and admin get 404), 409 on an ended session, any adapter failure, a missing method or a bad id gives 503 `speech_unavailable` with no internals. Good.
- **Cleanup:** the pipeline `end()` is idempotent and covers peer hang-up, the open stt stream and the transport. Core keeps ended sessions in an in-memory map forever (see nit 1). No audio passes core.

## Nits (non-blocking)
1. `sessions` map in core is never pruned; add a TTL or drop ended entries after a period. Sessions are also lost on a core restart while the speech session lives; the speech service should end sessions that never get an answer within a timeout.
2. A session created but never `end`ed (client gone before `answer`) leaks in both services; pair with nit 1.
3. `end()` swallows transport close errors silently; log the type only.
4. `_end_turn` creates a reply task without cancelling a still-running one; unreachable in call mode (speech cancels first) but push to talk `stop` during a reply would run two turns. Cancel first.
5. Audio time counts pcm bytes at 16 kHz mono (A); a different frame format would skew end-of-turn. Assert the format at the transport.
6. `voiceState` field `answered`/`deferred` are relayed from the speech service unvalidated beyond string arrays; fine until V6.

## For Grant
Nothing needs your decision: items 1-3 are build scope already in the ticket. Item 2 needs a token-issuing decision (device/app token with scope `ai` for the speech service) when Hrongar builds it.
