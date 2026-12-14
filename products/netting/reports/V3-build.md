# V3 build — text-to-speech (Hrongar)

Branch `netting/V3-tts`, on Lydia's V3 tests (647a34b9) with `origin/netting/V2-transcription` (59fa24c2) and `origin/netting/run` merged in (Markdown: both sides kept; code: V1 on `netting/run` equals the V1 branch, so the V1+V2 side was taken).

## Built
- `speech/netting_speech/adapters/tts.py`: `VOICE = "af_heart"` (A, one fixed Kokoro-82M voice, downloaded at install, never in the repo), `MAX_TEXT_CHARS = 2000` (A), `synthesize` / `stream` (pcm16 mono, 24 kHz), `FakeTts(available, delay_s)` (deterministic tones, one chunk per word), `KokoroTts` (lazy `kokoro` + `numpy` import, local weights only).
- `speech/netting_speech/gpu_queue.py`: `GpuQueue`, `TTS`, `BATCH`; one worker, no preemption, TTS before BATCH, FIFO within a priority, errors on the future.
- One queue: `SpeechConfig.queue` (default a new `GpuQueue`, closed with the app only when the app created it). V2's `JobQueue` keeps its FIFO job worker but runs the STT call through `config.queue` at `BATCH`; conversion (ffmpeg, CPU) stays outside it.
- `POST /tts { text, voice? }` -> `audio/wav`; 400 / 413 / 503 / 500 as in TEST-CONTRACT V3; no `/api/v1/tts`.
- Latency metric: `Server-Timing: tts;dur=<ms>` per response and `app.state.tts_ms` (last 100 renders).

## Results
- `pnpm test:speech`: 149 passed. `pnpm test`: 1307 passed, 16 todo (one run earlier had 1 timing flake that passed on rerun). `pnpm build`: green.
- No test edited; no ISSUES row needed.

## Host checks (TESTER-NOTES)
- Real Kokoro load with local files under `<models>/kokoro-82m/` (`*.pth`, `config.json`, `af_heart.pt`) and the 300 ms test sentence on the RTX A4000. The `kokoro` package's `KPipeline` may still try to fetch the G2P/voice data on first use: confirm no outbound traffic on the host.

## r2 (review r1 CHANGES, Lydia r2 tests 8ff4abf2)
- **Offline Kokoro:** `KokoroTts._load` forces `HF_HUB_OFFLINE`, `TRANSFORMERS_OFFLINE`, `HF_DATASETS_OFFLINE` = `1` before importing `kokoro`. It loads weights, `config.json`, the `af_heart` voice and G2P data only from `<models>/kokoro-82m/`. The spaCy wheel in `g2p/` is unpacked locally to `g2p/site` and put on `sys.path`, and `spacy.cli.download` is replaced with a fail-closed stub.
- **Fail closed:** without `g2p/` data, the voice, the weights or the config, `model_id()` is None (`tts: null`) and `_load`/`stream` raise `model file missing`; `kokoro` is never imported.
- **Install:** `install.MODELS` adds `kokoro-82m/config`, `kokoro-82m/voices`, `kokoro-82m/g2p` (spaCy `en_core_web_sm` wheel); urls and hashes are [placeholder] (ISSUES 43).
- **Cancel tokens:** `GpuQueue.submit(priority, fn, cancel=None)` skips and cancels a queued item whose event is set. `FakeTts/KokoroTts.stream(text, voice=None, cancel=None)` stop between chunks. `FakeTts(chunk_delay_s, sleep)` exists for fake-clock tests.
- **Aging (A):** `GpuQueue(clock=time.monotonic, aging_s=30.0)`: the oldest BATCH item waiting more than 30 s runs before items submitted after it.
- **Results:** `pnpm test` 1307 passed, 16 todo. `pnpm build` green. `pnpm test:speech` 162 passed, 2 failed: V1 tests that contradict r2 (ISSUES 45, 46), not edited.
- **Not done (V4):** `POST /tts` does not cancel when the client drops; the body is not capped before parsing (review nit).
