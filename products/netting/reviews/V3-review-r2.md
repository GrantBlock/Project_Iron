# V3 review r2 (Farengar, Reviewer Team A)

2026-12-14 · Branch `netting/V3-tts` @ `2756966a` · Scope: r1 blocking item B1, cancel token, aging, the V1-test alignment (ISSUES 49, 50).

**Verdict: PASS.**

Clean worktree: `pnpm install` and `pnpm build` green; `pnpm test:speech` 164 passed (149 + 15 new in `test_tts_r2.py`). I did not run the full `pnpm test` (the events retention flake is known and fixed on the V2 branch).

## B1 (resolved)
- `HF_HUB_OFFLINE`, `TRANSFORMERS_OFFLINE`, `HF_DATASETS_OFFLINE` are forced to "1" (not setdefault) in `_load` before the `kokoro` import; tests assert the values seen at import time, including when the caller had set them to 0.
- Weights, config, voice and G2P data load only from `<models_dir>/kokoro-82m/`; the spaCy English wheel is unpacked from `g2p/` and put on `sys.path`; `spacy.cli.download` is replaced by a function that raises "model file missing".
- `install.py` now downloads config, voice and the G2P wheel (names `kokoro-82m/{config,voices,g2p}`, unique).
- Fail closed: any of weights, config, voice or G2P missing -> `model_id()` None (`/status` tts null) and `_load` raises before importing `kokoro`; tested.

## Cancel token and aging (resolved)
- `stream(..., cancel=Event)` checks the token before the first chunk and between chunks; a pre-set token yields nothing. A running render stops within 300 ms on the fake clock; the queue is freed for the next job. `GpuQueue.submit(..., cancel=)` drops a queued item whose token is set. Uncancelled output is byte-identical.
- Aging (A, 30 s): a BATCH job waiting longer than `aging_s` runs before TTS submitted after it; under 30 s TTS still goes first; no preemption of a running job.

## V1-test alignment (keeps intent)
ISSUES 49 and 50 are Planner-approved. The empty/missing/empty-dir/one-stray-file null assertions remain (TTS now also requires the full layout); the install test still checks the three model ids, https URLs, 64-hex hashes, no weights in the package, and adds a uniqueness check. Nothing weakened.

## Notes for the host check and V4 (non-blocking)
1. Cancel granularity is one Kokoro sentence chunk; the 300 ms bound is proven on a fake clock only. Measure on the host GPU. A long single sentence could exceed it; split long sentences in V4 if so.
2. `POST /tts` does not yet cancel on client disconnect; wire the token in V4.
3. A long STT job is still one queue item (no preemption); chunk it in V2/V4.
4. Offline proof needs the TESTER-NOTES host check (no outbound traffic on first render); G2P wheel URL and hashes are `[placeholder]` (ISSUES 43).
5. r1 nits (unbounded `request.body()`, `torch.inference_mode()`) are unchanged and still open.

## For Grant
Nothing new.
