# NR3 — Real model checksums (Parakeet TDT 0.6B v3, Kokoro-82M, Silero VAD)

**Level:** Must · **Branch:** `netting/NR3-model-checksums` · **Run:** 2 · Source: `RUN2.md` row NR3, `ISSUES.md` 43, `TESTER-NOTES.md` Known follow-ups (1b) Speech.

## Task (RUN2 row)
Real model checksums for Parakeet TDT 0.6B v3, Kokoro-82M and Silero VAD from the published model files; refuse a placeholder hash before downloading (V1 follow-up).

## Acceptance
- No `000…0` hashes left; a wrong hash fails before the body is fetched (fake server).
- (A) If a hash can't be confirmed from the publisher, leave it `[placeholder]` and list it for Grant. Tests accept either a real 64-hex lowercase sha256 or the explicit marker `[placeholder]`; the downloader refuses the marker (and any malformed hash) before any network request.

## Contract for the Coder (`speech/netting_speech/install.py`)
- `PLACEHOLDER_SHA256 = "[placeholder]"` (was 64 zeros). Any `ModelSpec.sha256` that is not 64 hex (case-insensitive compare allowed) raises `ChecksumError` naming the model, for ALL models up front, before any fetcher/opener call and even if the target file exists.
- New seam (named here): `download(models, dest, fetcher=None, *, opener=None)`. `fetcher(url)->bytes` keeps working (existing tests). If `fetcher` is None, `opener(url)` is used: it returns a context manager with `read(n)`; the code reads bounded chunks (<= 16 MiB, never `read()` without size), hashes while writing to a `.partial-` temp file in the target dir, fsyncs, verifies, then `os.replace`. Mismatch or error: temp removed, existing target untouched, `ChecksumError` names the model. Response closed on every path.
- New `default_opener(url)`: urllib, https only (`ValueError` otherwise); default when neither is given.
- Pin real hashes from the publisher (HF LFS sha256 / GitHub) where confirmable; otherwise `[placeholder]` and list in ISSUES 43 for Grant. Do not change urls, names or filenames.

## Tests (`speech/tests/test_nr3_checksums.py`)
Table: no all-zero hash; each hash is 64 lowercase hex or the marker; three named models present. Refusal: placeholder/zeros/empty/short/long/non-hex raise before 0 fetcher and 0 opener calls; one bad spec blocks the good ones; refused even if file exists; shipped table never touches the network while any placeholder remains. Wrong hash: streams, `ChecksumError`, old file kept, no partial. Streaming: bounded reads, mid-stream error cleanup, idempotent re-run opens nothing, response closed, default opener https-only.
