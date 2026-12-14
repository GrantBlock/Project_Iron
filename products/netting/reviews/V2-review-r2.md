# V2 review r2 (Farengar, Team A)

Branch `netting/V2-transcription` at `a3879af6`. Run here: `pnpm test` 1311 passed, 16 todo; `pnpm build` green; `pnpm test:speech` 147 passed.

**Verdict: PASS.** B1 and B2 are fixed; N1 and N2 were also done.

## Blocking items from r1
- **B1 fixed.** `FfmpegConvert.argv(fmt)` puts `-protocol_whitelist file,pipe` before `-i`, and forces the input demuxer from the declared format (`DEMUXERS`: mov, matroska, wav, mp3, ogg, flac). Nothing is sniffed, and hls and concat are never selected. Unknown formats are rejected. Tests check the whitelist order, a single `-i`, and a fake ffmpeg that honours the whitelist. The disguised playlist makes no network connection (no marker file).
- **B2 fixed.** Input is capped at 500 MB before conversion, in `app.py`. A `Content-Length` over the cap gets 413 and the body is not read. A chunked body is counted while streamed and stops at the cap. The path form checks `stat` first. ffmpeg stdout goes to a private temp file (0600), not memory, and stderr is discarded. The run is bounded by `-fs 480 MB` and `-t 4 h`, and the file size is checked afterwards. The runner result is also capped. Core rejects anything over 500 MB with 413 `too_large` before `speech.submit` (`speechMaxBytes`, default 500 MB).
- **N2 done.** `jobs_dir` is 0700 and job files are 0600 (tested).

## Test changes by Lydia (Planner-approved)
- `startVoiceEnv` now passes extra options through to `createCore`. This is harmless and needed for `speechMaxBytes`.
- The events retention test (`feed.test.ts`) keeps its intent: 1005 events, resume from 0, 1000 retained, the first is `ids[5]`. It adds a full order assertion `ids.slice(5)`, a longer drain (5 s) and a 30 s timeout. It is stronger, not weaker.

## Non-blocking
- Peak memory is still about 500 MB in and 480 MB out (bounded, A). Streaming to disk is a later improvement.
- The core idempotency map is unbounded and core jobs are in memory (r1). Keep these in ISSUES.

## Not checked
Real ffmpeg, Parakeet and real m4a/webm (host check in `TESTER-NOTES.md`).
