# V2 build report — Transcription jobs (Hrongar, Team A)

2026-12-14 · Branch `netting/V2-transcription` · Tests by Lydia at `ad8ca019` (not edited), V1 merged from `origin/netting/V1-speech-scaffold` (`21eff88a`).

## Built
- **Speech service:** `netting_speech/jobs.py` `JobQueue`: one daemon worker thread, FIFO, concurrency 1; each job is `jobs_dir/<id>.json` (atomic replace, no audio; input bytes live in memory only until the job ends); at startup `queued`/`running` become `failed` "Interrupted by a speech service restart; submit it again."; `jobs_dir` is created on the first job only. Transcript (A): `# Transcript`, blank line, `[HH:MM:SS.mmm] text` per segment. Errors are fixed strings ("Could not convert the audio.", "Transcription failed."); no exception text, path or trace.
- `app.py`: `POST /jobs` (raw bytes `?name=&language=` or JSON `{path, language?}` under `media_dir`, traversal/encoded/absolute refused), 202 `{id}`; 503 `stt_unavailable`; `GET /jobs` `{items}` newest first; `GET /jobs/{id}` (id regex, else 404). Jobs run off the request, so a disconnect does not stop them.
- `adapters/convert.py`: `ConvertError`, `FakeConvert`, `FfmpegConvert(runner)` with fixed argv `ffmpeg -nostdin -hide_banner -loglevel error -i pipe:0 -vn -ar 16000 -ac 1 -c:a pcm_s16le -f wav pipe:1`, format must be alphanumeric. The default runner writes the input to a private temp file and substitutes it for `pipe:0` (m4a needs a seekable input), `subprocess.run` list form, no shell, 600 s timeout (A), temp file always removed.
- `adapters/stt.py`: `FakeStt(segments=)`; `ParakeetStt.transcribe` loads the `.nemo` from `<models_dir>/parakeet-tdt-0.6b-v3/` lazily (NeMo import inside the method), segment timestamps in ms; `language` accepted, not forced (A: v3 auto-detects).
- `config.py`: `convert`, `jobs_dir` (`./jobs`), `media_dir` (`./media`).
- **Core:** `core/src/voice/transcribe.ts`: `POST /api/v1/transcribe` (scope `voice`, NT06 path rules, audio list, 404/400/`unsupported_format`, 503 `speech_unavailable`, 202 `{jobId}`), `GET /api/v1/jobs/:id` (owner only, else 404), Idempotency-Key per user (same body same job; different body 422), polling every `speechPollMs` (default 1000; 3 consecutive poll errors fail the job generically), transcript written through the store (`files.writeByPath`, new file or next version, `file.changed`), then `transcript.done {path, transcriptPath}` / `transcript.failed {path, error}` on `speech`. No network import in `core/src/voice/`; audio goes only to `adapters.speech.submit`. `httpSpeech` gains `submit`/`job` (loopback only, as V1). `files` gains `readByPath`/`writeByPath`.

## Run
- `pnpm test`: 1307 passed, 16 todo. `pnpm build`: green. `pnpm test:speech`: 122 passed.

## Not done here
Real Parakeet and real ffmpeg on real m4a/webm (`TESTER-NOTES.md` host check); core jobs are in memory (A, lost on a core restart; the transcript file stays); `main.ts` wiring of `httpSpeech` still waits on ISSUES 43.
