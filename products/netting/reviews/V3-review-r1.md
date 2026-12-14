# V3 review r1 (Farengar, Reviewer Team A)

2026-12-14 · Branch `netting/V3-tts` @ `d0978aa2` · Scope: `speech/netting_speech/{adapters/tts.py,gpu_queue.py,app.py,jobs.py,config.py}`.

**Verdict: CHANGES (1 blocking item).**

Run in a clean worktree: `pnpm build` green; `pnpm test:speech` 149 passed. `pnpm test`: 1305 passed, 2 failed, both 5 s / 60 s timeouts under load in files this branch does not touch (`events/feed.test.ts` retention, `schedules/r2.test.ts` log tail); the build report also notes a timing flake. Not attributed to V3; rerun on a quiet machine.

## Blocking
1. **Real Kokoro path can fetch at runtime and sets no offline flags** (`adapters/tts.py` `_load`, VOICE.md self-hosted / nothing fetched at runtime). `KModel(config=, model=)` and the voice `.pt` path are local, but `KPipeline(lang_code="a", model=model)` builds a misaki English G2P, which can pull its spaCy model (`en_core_web_sm`, via pip/spacy download) and other data on first use. Nothing in the service sets `HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1` or similar (grep: only `NETTING_SPEECH_MODELS_DIR` is read). The build report leaves this to a host check, but a host check cannot prove a fix that is not in the code. Required: before the `kokoro` import, set `os.environ["HF_HUB_OFFLINE"]="1"` and `TRANSFORMERS_OFFLINE="1"` (setdefault is not enough; force them); load only from the install-time model dir (already done for weights, config and voice); make the install step (V1 `install.py`) fetch the G2P/spaCy data so it exists at install time; and on a missing G2P resource fail with the generic "model file missing" error instead of downloading. Add a unit test with a fake `kokoro` module in `sys.modules` that asserts the env flags are set when `_load` runs and that no connection is attempted. Keep the TESTER-NOTES host check (no outbound traffic on first render).

## Checked and fine
- Text caps: empty / whitespace / non-string / non-object / invalid JSON -> 400; over 2000 characters -> 413 (2000 passes); GET 405; no `/api/v1/tts`; `/status` unchanged.
- Voice: fixed `af_heart` (A); `None` or `VOICE` accepted, anything else 400 at the route and `ValueError` in the adapter; the adapter ignores the caller's voice and uses the local voice file.
- Errors: 500 `tts_failed` and 503 `tts_unavailable` carry fixed text; the log line carries no exception text; the next call recovers. Queue close cancels pending futures (the `CancelledError` is not swallowed into a 200).
- Queue: one worker, `(priority, seq)` heap gives TTS before BATCH and FIFO within a priority; no preemption; job errors land on the future; submit after close raises. V2 `JobQueue` runs STT through the same `config.queue` at BATCH; the app closes the queue only when it created it. ffmpeg conversion stays outside it.
- Loopback only: `__main__` validates the host before binding (V1); `/tts` makes no connection (autouse guard passes).
- Latency metric: `Server-Timing` header and `app.state.tts_ms`.

## Non-blocking, needed before V4 (raise as V4 dependencies)
1. **Cancellation is not supported for a running render, and a dropped HTTP client does not cancel queued work.** `submit` returns a `Future`, so `cancel()` works only while queued; `synthesize` is one blocking call with no cancel token, so V4 barge-in (stop under 300 ms) cannot abort a running render, and a client disconnect on `POST /tts` still renders. Suggest for V4: a `threading.Event` passed to the job, `stream()` checked between chunks, and `GpuQueue.submit` returning a handle with `cancel()`.
2. **Strict priority has no aging, and one batch job is one queue item.** Continuous TTS can starve BATCH forever (acceptable for the contract while TTS is bursty and V4 is single-user, but state it), and a long transcription is a single STT call that blocks TTS for its whole duration (no preemption), which defeats the 300 ms goal while a recording transcribes. Suggest chunking the STT call (for example per 30-60 s of audio, one queue item each) in V2/V4, and a bounded-wait rule (a BATCH job waiting over N s runs next) if starvation is a concern. The contract requires no preemption, so I did not block on this.

## Nits
- `await request.body()` reads an unbounded body before the 2000-character check; cap the body (for example 64 KB) before parsing.
- Length uses `len(text)` on the untrimmed text; fine, but say so in the contract.
- The WAV is built in memory with no streaming; fine until V4.
- `FakeTts.stream` takes a `voice` argument that `TtsAdapter.stream` does not declare; align the protocol.
- `KokoroTts.stream` runs the whole generator inside the queue job only for `synthesize`; a future streaming route must keep the iteration on the queue thread.
- No `generation`/`torch.no_grad()` guard around the pipeline call; add `torch.inference_mode()` on the host.

## For Grant
Nothing new. The G2P data (spaCy English model) must be added to the install-time download list with a real hash (same open item as ISSUES 43).
