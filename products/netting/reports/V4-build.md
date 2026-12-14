# V4 build — live pipeline (Hrongar)

Branch `netting/V4-live-pipeline`, on Lydia's V4 tests (5cc05563) with `origin/netting/V3-tts` (d0978aa2) merged (TEST-CONTRACT.md: both sides kept, one duplicated V3 section dropped; speech code: V3's). `origin/netting/run` was already contained.

## Built
- `speech/netting_speech/pipeline.py`: `Pipeline(stt, vad, llm, tts, transport, clock, mode)`. One reader task on `transport.recv()`; call mode ends a turn after `vad.end_of_turn_ms` of silence counted in audio time (16 kHz pcm16, A); push to talk feeds only audio between `start`/`stop` marks and replies with captions only. Each turn is one task: stt `finish()` -> user final caption -> `llm.turn(history, text)` -> one `tts.stream` per llm chunk -> `send_audio`. Barge-in (speech while a turn task runs, or switching to push to talk) cancels the task at once, closes the llm and tts generators and calls `clear_audio()`; the agent's final caption and history keep only the chunks that started speaking (A). An llm exception ends that turn quietly. `end()` and peer hang-up cancel everything, cancel an open stt stream, close the transport; idempotent. All waits go through `clock`.
- `QueuedTts(tts, queue)` in `pipeline.py`: wraps V3's sync `stream()` so each chunk is made on the one `GpuQueue` at `TTS` priority (not covered by the V4 tests).
- `speech/netting_speech/adapters/llm.py`: `CoreLlm(post=...)` -> `post("/api/v1/ai/run", {action:"voice.turn", input:{history,text}, stream:true})`; no default host.
- `speech/netting_speech/transport.py`: `make_transport("smallwebrtc")` imports Pipecat lazily; absent -> `RuntimeError`; unknown -> `ValueError`. Untested (host check).
- Core: `core/src/voice/sessions.ts` — `POST /api/v1/voice/sessions`, `POST /{id}/answer|mode|end`, `GET /{id}`; scope `voice`, per user (others and admin 404), 409 on an ended session, adapter failure 503 `speech_unavailable`. `SpeechAdapter` gains `voiceCreate/voiceAnswer/voiceMode/voiceEnd/voiceState`; `httpSpeech` maps them to `<speech>/voice/sessions…` on loopback (A wire format).

## Not built (next)
- The speech service's own `/voice/sessions` HTTP routes and the glue from them to `Pipeline` + the real SmallWebRTC transport, and a real loopback `post` for `CoreLlm` (core's `voice.turn` action). Real WebRTC, Silero, Parakeet streaming, Kokoro and real latency stay `TESTER-NOTES.md` host checks.

## Results
- `pnpm test:speech`: 174 passed. `pnpm test`: 1330 passed, 16 todo (a first run under load had 2 failures that passed on rerun; timing flakes, A). `pnpm build`: green.
- No test edited; no ISSUES row needed.
