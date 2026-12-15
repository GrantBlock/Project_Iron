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
