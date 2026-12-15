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

## r1b: no restart loop before setup (Planner decision, Irileth, A)
- `netting-speech.service`: `ConditionPathExists=/var/lib/netting/speech-ai.token`. No token yet = unit skipped (condition failed), not failed; no restart loop.
- New `host/systemd/netting-speech.path` (`PathExists=` the same path, `Unit=netting-speech.service`, `WantedBy=multi-user.target`), shipped at `lib/systemd/system/` (HOST_FILES).
- postinst: `systemctl enable netting-speech.path` after the service loop; `systemctl start netting-speech.path` after the speech restart (so the watch is live without a reboot). NR1 start order unchanged (core, speech, radicale).
- prerm (A): stops and disables `netting-speech.path` with the other units on remove.
- Tests: new `install/test/nr2-path.test.ts` (8): condition present and equal to the LoadCredential= source, path unit fields, shipped byte for byte 0644, enabled after daemon-reload, NR1 order, prerm. `units.test.ts` / `nr1.test.ts` not edited.
- `pnpm vitest run`: 1900 passed, 3 failed (the same 3 conflicts above). `pnpm -r run build`: OK.
- Host check: before setup, `systemctl status netting-speech` shows "start condition unmet", `netting-speech.path` active (waiting); after setup, speech becomes active without a manual start.

## r2: Planner must-fixes (Irileth) on review r1 nits 1, 3, 4
- **Nit 1, production caller.** There was no production completion route (only `GET /setup`, and nothing wrote `setup-done`). Added (A) `POST /setup/complete` in `firstRun.ts`, wired in `server.ts` to the same `completeSetup()` the `Core` exposes: registered only with `--first-run` (`netting-core-start` adds it while the marker is absent), loopback socket peers only (else 404), JSON content type only (415; no cross-site form), 409 `no_admin` with no admin user, idempotent (200 and nothing written once done), 500 `setup_failed` with no path or token in the body. GUIDE step 8 and TESTER-NOTES "Known follow-ups" updated; the wizard should call it. Still open: no production route creates the first admin user.
- **Nit 3, service device match.** `issueServiceDevice` now matches only kind `host`, owned by the oldest admin, carrying core's marker capability `netting-service:<name>` (set only at creation; pairing and PATCH never set `devices.capabilities`). A user-paired or renamed-to-`speech` device is never rewritten; a renamed service device is still found. (A) A `speech` device issued by r1 code (no marker) is not matched; irrelevant since r1 had no production caller.
- **Nit 4, token path.** `..` segments (and NUL) are refused in absolute and relative `NETTING_SPEECH_TOKEN_PATH`. Relative paths are still accepted (under the data dir): the r1 test in `nr2.test.ts` requires it and existing tests are not edited. Refusing relative paths outright needs that test changed (Planner's call).
- Tests: new `core/test/nr2-r2.test.ts` (25): the route built as `run()` builds core (`loadConfig` -> `createConfiguredCore`, `--first-run`) writes the 0600 token and marker (inject and real loopback socket), idempotent, 409/404/415/500 cases, restart without `--first-run`; service device match (renamed admin device, member device, renamed service device); path refusals. No existing test edited.
- `pnpm vitest run`: 1928 passed, 16 todo, 0 failed. `pnpm -r run build`: OK. `tsc --noEmit` (core): clean. Speech pytest: 298 passed.

## Retest (Lydia, Tester Team A)
Branch `netting/NR2-speech-token` at r2, review r2 PASS.
- `pnpm vitest run` x3: 1928 passed, 16 todo, 0 failed each run; 108 files passed, 1 skipped. No flake.
- `pnpm -r run build`: OK.
- Speech pytest x3: 298 passed each run. No flake.
- Host checks (systemd, journalctl, `ss`) cannot run in the cloud; listed in `TESTER-NOTES.md` "Run 2 NR2 host check" for Grant, with follow-ups (a) `done` before marker write (NR6), (b) no first-admin creation in production (install-day blocker), (c) existing token file not checked against the DB, (d) path unit start rate limit on repeated speech crashes.
