# NR2 build: speech token and wiring (Hrongar)

Branch `netting/NR2-speech-token` (on NR1). Ticket: `tickets/NR2.md`.

## What changed
- `core/src/speechToken.ts`: `ensureSpeechToken(path, issue)`. Keeps an existing regular file (re-tightened to 0600 via the open fd, `O_NOFOLLOW`); a symlink or non-file rejects and is never touched; a missing file gets a new token, written to an `O_EXCL` 0600 temp file in the same dir, fsynced, renamed.
- `identity.issueServiceDevice(name, scopes)`: device `speech`, kind `host`, scopes `["ai"]`, owned by the oldest admin. If a live `speech` device exists, its old tokens are revoked and it gets one new token.
- `createCore({ speechTokenPath })`: `completeSetup()` rejects with no admin user (no file, no marker), then issues the token, then writes the marker. Unset = unchanged.
- `loadConfig`: `speechUrl` (`NETTING_SPEECH_URL`, default `http://127.0.0.1:8765`, loopback http(s), no credentials; shared check `parseSpeechUrl`), `speechTokenPath` (`NETTING_SPEECH_TOKEN_PATH`, default `/var/lib/netting/speech-ai.token`; relative = under data dir; `..` refused).
- `main.ts`: `createConfiguredCore(cfg, overrides?)` wires `httpSpeech(cfg.speechUrl)` and the token path; `run()` uses it.
- Units: core ExecStart adds `--bind 127.0.0.1:3800`; speech gets `NETTING_CORE_URL=http://127.0.0.1:3800` and `LoadCredential=speech-ai.token:/var/lib/netting/speech-ai.token`. postinst untouched.
- Speech: `config.read_core_token(env)`, `CoreLlm.from_env(env)`, `VoiceSessions._models()` builds a missing llm through it per session (failure = existing 503).

## (A)
- Core's local plain-HTTP port is 3800 (the existing `NETTING_PORT` default).
- A missing token file means "rotate the token on the live `speech` device", not "new device". The test needs one `speech` device in `/devices`, which also lists revoked devices. A device revoked in the hub gets a new device at the next setup.
- Token rotation does not call `onRevoke` (the device stays live; tokens are checked per request).
- An empty token file counts as missing.

## Test conflicts (older tests, not edited)
- `install/test/units.test.ts` "secrets only via LoadCredential= from /etc/netting/secrets (N15)" vs NR2's `/var/lib/netting/speech-ai.token` credential (ISSUES 56 revision).
- `install/test/units.test.ts` and `install/test/nr1.test.ts` expect exactly 2 core binds; the NR2 revision adds a third loopback bind. If NETTING_CORE_URL used :443 instead, those would pass, but would break once 443 gets TLS.

## Results
- `pnpm vitest run`: 1892 passed, 3 failed (the conflicts above). All NR2 tests pass.
- `pnpm -r run build`: OK. `tsc --noEmit` (core): clean.
- Speech pytest: 298 passed.

## Host checks (TESTER-NOTES)
`systemctl` start order; `ss -ltn` shows 127.0.0.1:3800 only for the new bind; `ls -l /var/lib/netting/speech-ai.token` is `-rw------- netting`; `journalctl -u netting-core -u netting-speech` holds no token; revoke `speech` in Devices, next voice turn fails cleanly. Note: systemd fails a unit whose `LoadCredential=` source is missing, so netting-speech will not start (restart loop) until setup has written the token; check this on the host and decide if that is acceptable.
