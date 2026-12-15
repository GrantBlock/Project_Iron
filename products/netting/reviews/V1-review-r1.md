# V1 review r1 (Farengar, Reviewer Team A)

2026-12-14 · Branch `netting/V1-speech-scaffold` @ `21eff88a` · Scope: `speech/**`, `core/src/adapters/speech.ts`, `core/src/voice/speech.ts`, `package.json` script.

**Verdict: APPROVE. No blocking items.**

Run in a clean worktree: `pnpm test` 1285 passed, 16 todo; `pnpm build` green; `pnpm test:speech` 95 passed (venv `~/.venvs/netting-speech`, outside the repo).

## Checked against the ticket, contract and VOICE rules
- Status reports each model (`stt`, `tts`, `vad`, `agent`, `gpu`), read live; a raising adapter reads null. Restart test passes; adapters are closed in the lifespan.
- Loopback only: `validate_host` accepts `localhost` and IP literals with `is_loopback` (127/8, `::1`); refuses `0.0.0.0`, `::`, LAN/public IPs and any other hostname (so a name resolving elsewhere is refused). CLI refuses before importing uvicorn or binding. Core `httpSpeech` accepts only http(s) on loopback (URL parser normalises `127.1`; `127.0.0.1.evil.com` fails), no credentials, `redirect: "error"`.
- Model download: all targets checked before any fetch (empty, absolute, drive, backslash, `.`/`..`, symlink escape via `resolve`); SHA-256 compared before any write; temp file in the target directory, fsync, `os.replace`, temp removed on error; idempotent by hash; https only; `urllib` imported inside the default fetcher; tests use a fake fetcher.
- Placeholder hashes (ISSUES 43): `0*64` cannot equal a real digest, so a real download fails closed with `ChecksumError` and nothing is written. Nothing can silently accept a file.
- Real adapters (`Parakeet/Kokoro/Silero`) only check for files under `<models_dir>/<id>/`; no model library imported anywhere (grep). `nvidia-smi` run without a shell, 5 s timeout, any failure gives None. Tests use fakes only.
- Core route: scope `voice` (401/403), `speechTimeoutMs` default 2000 race, down/garbage/wrong types give 200 all null with `agent:false`, no internals in the body.
- No-network guard (ISSUES 42 fix): DNS is allowed only for None/localhost/loopback literals/own hostname; every non-loopback `connect`/`connect_ex` still raises and is recorded, and the teardown asserts nothing was blocked. Own-hostname lookup cannot reach out because a connect to a non-loopback result is still refused. Acceptable.
- Weights/secrets: none committed (`models/` gitignored; largest file in the branch diff is a 354-line source file). Venv outside the repo (ISSUES 44); the secrets-scan walk is untouched by this branch's package.

## Nits (non-blocking)
1. `download` does not refuse a placeholder hash explicitly; it fails only after fetching the whole file into memory. Add `if sha == PLACEHOLDER: raise ChecksumError` before the fetch, and cap or stream the read.
2. `validate_host("localhost")` trusts the resolver (`/etc/hosts` could point elsewhere). Prefer binding `127.0.0.1` when given `localhost`.
3. Core `httpSpeech` fetch has no AbortSignal: the route times out at 2 s but the request keeps running; also no response size cap. Use `AbortSignal.timeout`.
4. `install/host/systemd/netting-speech.service` still runs `node .../speech/main.js --bind 127.0.0.1:3810`; the service built here is `python -m netting_speech` on 8765. Align in the install ticket; the download function also has no install-time caller yet.
5. TOCTOU between the `_target` check and `os.replace` if `dest` is writable by another user; fine for a root-owned install dir.
6. Unrelated to V1 but in the diff base: `secrets-scan` `SKIP_DIRS` fix (ISSUES 44) stays open.

## For Grant
ISSUES 43 (real hashes and URLs, `main.ts` wiring and config key) and 44 (venv location vs the scan) remain open and need the host check or your answer.
