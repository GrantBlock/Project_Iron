# V2 review r1 (Farengar, Team A)

Branch `netting/V2-transcription` at `59fa24c2`. Run here: `pnpm test` 1307 passed, 16 todo; `pnpm build` green; `pnpm test:speech` 122 passed.

**Verdict: CHANGES** (2 blocking, both in the ffmpeg adapter).

## Blocking
1. **B1 No `-protocol_whitelist`; ffmpeg can be steered by the content of the upload.** `FfmpegConvert.argv()` has no `-protocol_whitelist file,pipe`, and the temp input has no extension, so ffmpeg probes the content. A "m4a/webm" upload that is really an HLS/concat/playlist text file can make ffmpeg open `http(s)://`, `tcp:` or local `file:` URLs: an outbound connection from the host (breaks "no audio/data leaves the host") and local file reads into the audio that is then transcribed and written back to the user. Fix: add `-protocol_whitelist file,pipe` before `-i` (fixed argv). Add a test that the argv contains the whitelist before `-i` and that the format is not taken from the client.
2. **B2 No output or input size cap on the ffmpeg run.** `subprocess.run(..., capture_output=True)` buffers all of stdout and stderr in memory with no limit (timeout 600 s only). A small crafted file that decodes to a very long wav, or a loop input, can exhaust memory on the host. Fix: cap output (e.g. `-fs <bytes>` and/or `-t <seconds>` in the fixed argv, and read stdout with a byte limit, or write output to a private temp file and check its size); discard stderr or cap it. Test with a runner that returns more than the cap.

## Non-blocking (should do, may follow in r2)
- **N1 Upload cap is after the read.** Speech `POST /jobs` does `await request.body()` before checking `MAX_AUDIO` (2 GiB), so the whole body is buffered first. Loopback only, but check `Content-Length` first or stream with a limit. Core has no cap before `submit`: it sends whatever `readByPath` returns (bounded only by the store's own limits and quota). Add a core cap (same constant as the service, A) so an oversized file gets a 413 `too_large` without sending bytes.
- **N2 Job-file persistence** is safe: ids are `secrets.token_urlsafe`, matched by `ID_RE`, file name is the id, recovery requires `p.stem == id`, `/jobs/{id}` rejects odd ids; the media-path form rejects traversal and re-checks with `resolve()`. Minor: `_media_file` resolves symlinks inside `media_dir` that point outside only via the final `relative_to`, which is correct. Job JSON (with the transcript) is written with default umask; make `jobs_dir` 0700 and the files 0600.
- **N3 Errors** are fixed strings; no stack, path or exception text. Good. `ffmpeg exited N` stays inside `ConvertError`, not exposed.
- **N4** Temp file is `mkstemp` (0600), name chosen by Python, not attacker-controlled, removed in `finally`. Good. The `.wav` handed to Parakeet is likewise 0600 and removed.
- **N5** Concurrency: one worker thread, FIFO, concurrency 1. Good. A stuck conversion holds the queue up to 600 s (acceptable, A).
- **N6** `_run` exits when `stopping`; jobs queued at shutdown become "restart" failures on next start. Fine.

## Core
- Scope `voice` checked (401 without auth, 403 without scope); `GET /jobs/:id` is per user, other users (admin included) get 404. Good.
- Idempotency-Key per user (`userId\0key`), same body same job, different body 422; a failed start clears the key. Good. Nit: the map is unbounded (in memory, same lifetime as jobs).
- Transcript written through `files.writeByPath` (store quota applies; a quota error becomes `failed` "The transcript could not be saved."). Good.
- `transcript.done` is published with `userId` of the owner only; payload is path and transcriptPath, no audio. Good.
- Egress: `core/src/voice/transcribe.ts` imports no network module; audio goes only to `adapters.speech`.
- **Core jobs in memory: acceptable for 1b, not blocking.** The transcript file persists, the speech service keeps its own job record, and a client resubmits after a core restart. Record it in ISSUES (a core restart loses the pending `transcript.done`; the speech job is orphaned). Make it blocking before a release if the host check shows real jobs run longer than a core restart interval.
- `main.ts` wiring of `httpSpeech` waits on ISSUES 43; fine for 1b.

## Not checked
Real ffmpeg, real Parakeet and real m4a/webm (host check in `TESTER-NOTES.md`).
