# NR3 build (Hrongar)

Branch `netting/NR3-model-checksums`, on Lydia's tests (`speech/tests/test_nr3_checksums.py`).

## Built
- `speech/netting_speech/install.py`: `PLACEHOLDER_SHA256 = "[placeholder]"`; `_check_hash` refuses the marker, all-zero, empty, wrong-length and non-hex hashes with `ChecksumError` naming the model, for every model before any fetcher/opener call (even if the file exists).
- `download(models, dest, fetcher=None, *, opener=None)`: `fetcher` path unchanged; otherwise `opener(url)` (default `default_opener`, urllib, https only, `ValueError` otherwise) is streamed in 1 MiB reads into a `.partial-` temp file, hashed while writing, fsynced, verified, then `os.replace`d. Response closed via `with`; temp removed on mismatch or error; old target kept.

## Checksums
- Real: `silero` (snakers4/silero-vad master @ 446da2ad), `kokoro-82m/g2p` (spacy-models release `en_core_web_sm-3.8.0`). Computed from the publisher's files in a scratch dir; nothing committed.
- `[placeholder]` for Grant: `parakeet-tdt-0.6b-v3`, `kokoro-82m`, `kokoro-82m/config`, `kokoro-82m/voices` (huggingface.co blocked from this session). ISSUES 43.

## Results
- speech pytest: 314 passed, 1 failed. NR3 file: all pass.
- The failure is V1 `tests/test_install.py::test_default_model_list_names_the_three_models_and_holds_no_weights`: it requires every shipped hash to be 64 hex, which contradicts NR3's `[placeholder]` marker. Left unchanged for Lydia (it passes once the four HF hashes are pinned).
- No TS touched.

## r2 (Hrongar, after Farengar r1 CHANGES)
- Must-fix: `default_opener` and `default_fetcher` now open through `_build_https_opener()`, whose redirect handler raises `ValueError` for any non-https `Location` (http, ftp, file, relative-to-http), checked before urllib's own scheme check, on 301/302/303/307/308. urllib stays a function-local import.
- `silero` url pinned to commit `446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4` (`SILERO_COMMIT`; full id from `git ls-remote`, still master HEAD today). The file itself could not be re-downloaded here (GitHub raw blocked by the session proxy), so the hash is the r1 value, not re-verified; Grant or the host check should confirm it.
- Final files are chmod `0644` after verify, just before `os.replace` (the file is 0644 the moment it appears; temp is 0600 while writing).
- (A) `ModelSpec.max_bytes`, default `MAX_BYTES` = 4 GiB; a body past the cap aborts with `DownloadError`, temp removed, old file kept. Fetcher path checks it too.
- `DownloadError(OSError)` wraps open/read/write OSErrors (model named, cause chained); hash failures stay `ChecksumError`; redirect refusals stay `ValueError`.
- Tests: new `speech/tests/test_nr3_r2.py` (fake urllib HTTPS transport, no network); Lydia's tests untouched.
- speech pytest: 331 passed, 1 failed (the known V1 `test_install.py` hash case).

## Retest (Lydia, 2026-12-15)
- Test change (Planner-approved, Irileth 2026-12-15, ISSUES 56): `test_install.py::test_default_model_list_names_the_three_models_and_holds_no_weights` now accepts a sha256 that is 64 lowercase hex or exactly `PLACEHOLDER_SHA256`, never all zeros; other checks kept.
- speech pytest x3: 332 passed each, 0 failed, no flake. Silero hash is `[placeholder]` (2a80a846).
- Read and confirmed Farengar's r2 points in `install.py`: non-https redirects refused (`_build_https_opener`, used by opener and fetcher), final files chmod 0644 before `os.replace`, per-model size cap (`max_bytes`, default 4 GiB).
- Not done in the cloud: the host check (five files to pin; steps in `TESTER-NOTES.md`, "Run 2 NR3 host check").
- Verdict: PASS for the cloud retest.
