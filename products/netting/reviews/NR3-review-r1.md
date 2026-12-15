# NR3 review r1 (Farengar)

Branch `netting/NR3-model-checksums` vs `origin/netting/run`. Speech pytest: 314 passed, 1 failed (the known, Planner-approved V1 `test_install.py` all-64-hex test; not counted).

**Verdict: CHANGES** (1 must-fix, small)

## Must-fix
1. `default_opener` is https-only for the first URL only. `urllib.request.urlopen` follows redirects to `http://` and `ftp://` (the default `HTTPRedirectHandler` allows http, https, ftp), so a 3xx from a GitHub/HF URL can move the body fetch off TLS. The pinned hash keeps integrity, but the ticket says "https only". Fix: build the opener with an `HTTPRedirectHandler` subclass whose `redirect_request` raises `ValueError` unless the new URL starts with `https://`, and use `build_opener(handler).open(url, timeout=60)`. Add a test with a fake handler/redirect to `http://`. (`default_fetcher` has the same gap; it is the legacy path, so a nit.)

## Checked and fine
- All hashes are validated for every model before any fetcher/opener call, even if the file exists. Placeholder, zeros, empty, short, long and non-hex are refused. Case-insensitive match, lowercased for compare.
- Streaming: 1 MiB `read(n)` only, never `read()`. Hash is computed while writing. flush, fsync, verify, then `os.replace`. Temp (`mkstemp` `.partial-XXXX`, unique, in the target dir, mode 0600) is removed on any failure (`BaseException`). The old target is untouched on failure. The response is closed via `with`.
- Path traversal: `_target` refuses empty, backslash, drive-letter, absolute, `.`/`..` and resolve-outside-dest names, for all models before any fetch. Temp names cannot escape or collide.
- Hashes: `spacy en_core_web_sm-3.8.0` wheel hash independently reproduced (matches `1932429d...`). `silero` hash could not be re-verified here (GitHub blocked by the session proxy). The cited source is the publisher repo at a named commit; Grant or the host check should re-verify. The four HF models are `[placeholder]`, none invented, all listed in ISSUES 43.
- No real hosts or IPs beyond public publisher URLs, no keys. No tests removed or weakened (0 deleted lines in tests).

## Nits
- Mid-stream read errors propagate as the raw exception, not `ChecksumError` naming the model (the ticket says "Mismatch or error"). Tests pass, so this is optional.
- No total-size cap on the streamed body. A hostile server could fill the disk before the hash fails. Optional: stop at a max byte count per model.
- Final model files are 0600 (from `mkstemp`). If the service runs as a different user than the installer, it cannot read them. Consider `os.chmod(tmp, 0o644)` before replace.
- The `silero` url tracks `master`, so an upstream change fails closed (documented). Pinning the url to the commit would be sturdier, but the ticket says do not change urls.
