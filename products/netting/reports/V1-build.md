# V1 build report — Speech service scaffold (Hrongar, Team A)

2026-12-14 · Branch `netting/V1-speech-scaffold` · Tests by Lydia at `ac44cba2` (not edited).

## Built
- `speech/` Python package `netting_speech` (AGPL-3.0-only, SPDX line on every `.py`): `create_app(config)` FastAPI with lifespan (`close()` on each adapter at shutdown), `GET /status` read live (`stt`, `tts`, `vad`, `agent`, `gpu`; a raising adapter reads `null`; `agent` = flag and STT present). Adapters `stt/tts/vad/gpu` with fakes; real `ParakeetStt/KokoroTts/SileroVad` only check `<models_dir>/<id>/` holds a file and import no model library; `NvidiaSmiGpu` runs `nvidia-smi` without a shell, 5 s timeout, any failure is `None`. `config.validate_host` (loopback only). `python -m netting_speech --host --port` refuses non-loopback before binding. `install.download(models, dest, fetcher)`: all paths checked before any fetch, SHA-256 verified before a temp file in `dest` is renamed into place, idempotent; default fetcher imports `urllib.request` inside the function. `MODELS` hashes are placeholders (ISSUES 43).
- Core: `core/src/adapters/speech.ts` (`SpeechAdapter`, `noopSpeech`, `httpSpeech` loopback-only), `core/src/voice/speech.ts` route `GET /api/v1/speech/status` (scope `voice`; down, garbage or over `speechTimeoutMs` (default 2000) gives 200 all null, `agent:false`).

## Run
- `pnpm test` (Vitest): 1285 passed, 16 todo. `pnpm build`: green.
- `pnpm test:speech` (new): runs `python -m pytest -q` in `speech/` with the venv at `$NETTING_SPEECH_VENV` (default `~/.venvs/netting-speech`; deps fastapi, uvicorn, httpx, pytest; no model libraries). Result: 94 passed, 1 failed, 1 error, both from test bugs (ISSUES 41, 42).
- The venv is not in `speech/.venv`: the NT15 secrets scan walks the disk and flags certifi's `cacert.pem` there (ISSUES 44).

## Not done here
Real models and GPU on the host (`TESTER-NOTES.md`); `main.ts` wiring of `httpSpeech` from config (no config key decided, ISSUES 43).
