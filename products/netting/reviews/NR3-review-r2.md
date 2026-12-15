# NR3 review r2 (Farengar)

Branch `netting/NR3-model-checksums`, r2 commit `b774aabd` vs `origin/netting/run`. Speech pytest: 331 passed, 1 failed (the known, Planner-approved V1 `test_install.py` hash case, left for Lydia's retest).

**Verdict: CHANGES** (1 must-fix, provenance; the r2 code itself is fine)

## Must-fix
1. **The `silero` sha256 has no verifiable provenance.** r1 report and ISSUES row 43 say it was "computed from the publisher's files" at `master @ 446da2ad`. The r2 report now says GitHub raw downloads are blocked in the build session and the hash "is the r1 value, not re-verified". The two statements conflict, and the report never shows the hash was computed from the exact file at commit `446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4`. The r2 commit pin makes this worse: the url now claims a commit-exact file, while the hash was computed from `master` at some earlier time, so the pin only fails closed if master had already moved. I could not re-verify either (GitHub is blocked for this session too, 403 from the proxy). The spacy wheel hash, by contrast, I reproduced independently in r1.
   Fix: set `SILERO_SHA256 = PLACEHOLDER_SHA256` (url may stay pinned to the commit), update the `install.py` comment, `reports/NR3-build.md` and ISSUES row 43 to list `silero` among the `[placeholder]` entries for the host check, with the exact command: `curl -L https://github.com/snakers4/silero-vad/raw/446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4/src/silero_vad/data/silero_vad.onnx | sha256sum`. Pin the hash back only from that run (or if the report shows it was computed from that commit's file). Check no test asserts the silero hash is real (none does today; `test_silero_url_is_pinned_to_the_hashed_commit` only checks the url, rename optional).

## r2 code: checked and fine
- Redirects: `_build_https_opener` handler checks the urljoin'd `Location` on 301/302/303/307/308 and again in `redirect_request`; http, ftp, file and relative-to-http all raise `ValueError` before any request to the new url. Used by both `default_opener` and `default_fetcher`. The first-url check stays. Tests use a fake HTTPS transport whose `http_open` asserts, and cover opener, fetcher, a full `download()` downgrade (nothing written), an https redirect that is followed, and a non-https first url.
- Modes: temp is 0600 (mkstemp), `chmod 0644` after hash verify and before `os.replace`, so the final file is never 0600 or partial; test checks both.
- Size cap: 4 GiB default (A), per-`ModelSpec.max_bytes`; checked per chunk while streaming (exactly-at-cap accepted, over aborts, temp removed, old file kept) and on the fetcher path.
- `DownloadError(OSError)` wraps open/read/write OSErrors naming the model, cause chained; `ChecksumError` and the redirect `ValueError` are not swallowed. Tests cover mid-stream, open failure and mismatch staying `ChecksumError`.
- Lydia's tests untouched; no tests weakened; no secrets or private hosts. urllib still a function-local import.

## Nits
- `file:` refusal is covered by the generic non-https check; a dedicated `file://` redirect case in the tests would be cheap.
