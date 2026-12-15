# NR2 review, round 1 (Farengar, Team A reviewer)

Branch `netting/NR2-speech-token`, diffed against the NR1 tip. Verdict: **PASS** (no must-fix; nits below).

## Run
- `pnpm vitest run`: 1903 passed, 16 todo, 0 failed (the 3 conflicts in the build report are resolved by ISSUES 56/57).
- `pnpm -r run build`: OK.
- Speech pytest: 298 passed.

## Checked, no findings
- **Token issuance:** `completeSetup` checks for an admin first (none: rejects, no file, no marker), then issues, then writes the marker. Device `speech`, kind `host`, scopes exactly `["ai"]`, never `admin`, so `isAdmin` is false for it.
- **File handling:** existing file is `lstat`-checked (symlink or non-file rejected), opened `O_NOFOLLOW`, `fstat`-rechecked, `fchmod` 0600 via the fd (no lstat/open race). New file: `O_EXCL|O_NOFOLLOW` 0600 temp in the same dir, fsync, rename (replaces a planted symlink, never follows it); temp is unlinked on failure. Errors carry paths, not content.
- **Reissue:** a missing file rotates the live `speech` device (old tokens revoked), extra live `speech` devices are revoked. A revoked token gives 401 (tested), and `CoreLlm` raises `core answered 401` without content.
- **No logging:** the token is never logged in core or speech (`CoreLlm.__repr__` hides it; Fastify redacts Authorization). `read_core_token` errors never include the content.
- **loadConfig:** `NETTING_SPEECH_URL` is loopback http(s) only. I probed `127.0.0.1.evil.com`, `0.0.0.0`, `localhost@evil.com`, `ftp://`, empty and `[::ffff:127.0.0.1]`: all throw. `127.1` and `2130706433` normalize to 127.0.0.1 (fine). Relative token path with `..` throws.
- **127.0.0.1:3800 bind:** it feeds the same Fastify instance as `127.0.0.1:443`, so the Host guard (421 unless the Host is listed) and bearer-token auth with per-route scopes apply identically. Nothing new bypasses auth. The only unauthenticated route, `/setup`, was already reachable on loopback `:443`, is peer-address gated and is closed by the marker. The `ai` token reaches only `ai`-scope routes. Bind is explicit 127.0.0.1, no wildcard.
- **Units:** `LoadCredential` source equals `ConditionPathExists` equals the path unit's `PathExists`. The path unit ships 0644 and is enabled and started in postinst. prerm stops and disables it. postinst does not touch the secrets dir or write the token. Core gets no new `ReadWritePaths`.
- **Speech:** `read_core_token` reads only `$CREDENTIALS_DIRECTORY/speech-ai.token` (empty or multi-line raises). `from_env` checks the loopback URL before reading the token. `_models()` builds the llm lazily, and a `ValueError` stays the 503.
- **ISSUES 56/57 test changes are narrow:** `units.test.ts` allows exactly one extra credential, only on netting-speech, and core must have none. The bind count goes from 2 to exactly 3, with one loopback plain bind whose port must equal the port in `NETTING_CORE_URL`, and the wildcard checks are kept. No assertions deleted.
- **Hygiene:** no secrets, tokens, contact details or financials in the diff.

## Nits (not blocking)
1. `completeSetup()` has no production caller: `main.ts` and `run()` never call it, so on a real host no token is issued and speech stays skipped until the wizard exists. Confirm this is a later task; add a TESTER-NOTES line.
2. An existing token file is kept without checking that its token is still live in the DB. After a DB reset or a hub revoke of the `speech` device, setup re-run keeps a dead token (speech then 401s). Consider validating, or documenting "delete the file to rotate".
3. `issueServiceDevice` matches any live device named `speech` of kind `host`, whoever owns it. A user-paired host device with that name would be rewritten (scopes forced to `ai`, tokens revoked). Consider also requiring `user_id` = the admin.
4. An absolute `NETTING_SPEECH_TOKEN_PATH` containing `..` is accepted (operator-controlled env, harmless).
5. `mkdir -p` of an existing parent follows a symlinked directory component (parents are root/netting-owned; acceptable).
6. systemd: if speech crashes repeatedly, the `PathExists` trigger can hit the start rate limit and put the path unit in failed state. Add to the host checks.
