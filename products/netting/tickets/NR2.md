# NR2 — Speech token and wiring

**Level:** Must · **Branch:** `netting/NR2-speech-token` (built on `netting/NR1-deb-core-speech`) · **Order:** second in Run 2.

## Task (RUN2 row NR2)
**Speech token and wiring.** Setup issues the speech service its `ai`-scope token (secret store, 0600); `main.ts` wiring and config key for the speech URL (ISSUES 43 part 2).
**Acceptance:** setup test: token file exists 0600, speech calls core with it, a revoked token gets 401.

## (A) Assumptions (Planner defaults, Irileth; Grant has not approved the names)
- `completeSetup()` (the wizard's last step) creates one service device: name `speech`, kind `host`, scopes `["ai"]` only, owned by the oldest admin user. Its token goes to the token file; the value is never logged or returned over HTTP.
- Token file: `/var/lib/netting/speech-ai.token` by default (core's own state dir, `StateDirectory=netting`, owned by `netting`), mode 0600, written atomically (temp file in the same directory, then rename; no temp left behind), never through a symlink. Parent directories are created.
- Re-running setup keeps the file and its token (mode re-tightened to 0600). If the file is missing, a new token is issued and the old `speech` device is revoked, so there is one live `speech` device.
- `createCore` option `speechTokenPath?: string`. Unset means no token is issued (existing tests and setups unchanged). With no admin user `completeSetup()` rejects and writes neither file nor marker.
- Config (`loadConfig`): `speechUrl` from `NETTING_SPEECH_URL`, default `http://127.0.0.1:8765`, loopback http(s) only (127/8, `::1`, `localhost`; no credentials), anything else throws at load. `speechTokenPath` from `NETTING_SPEECH_TOKEN_PATH`, default `/var/lib/netting/speech-ai.token`; a relative value is resolved under the data dir (for tests); a relative value with `..` throws.
- `main.ts` exports `createConfiguredCore(cfg, overrides?)` = `createCore` with `adapters.speech = httpSpeech(cfg.speechUrl)` and `speechTokenPath = cfg.speechTokenPath`; `run()` uses it. No other `createCore(` call in `main.ts`.
- Units: `netting-speech` has `LoadCredential=speech-ai.token:/var/lib/netting/speech-ai.token` and `Environment=NETTING_CORE_URL=http://127.0.0.1:<port>`; core must bind that loopback port (CoreLlm speaks plain http, so core adds a loopback-only plain-HTTP bind for local services beside `:443`; the Coder picks the port, 127.0.0.1 only). `netting-core` gets no new `ReadWritePaths`; `/etc/netting/secrets` stays root-owned and untouched (postinst does not chown it; Planner revision, ISSUES 56). postinst never writes the speech token.
- Speech service: `netting_speech.config.read_core_token(env=None)` reads `$CREDENTIALS_DIRECTORY/speech-ai.token` (trailing whitespace stripped); unset var, missing, empty or multi-line file raises `ValueError` without the content. No other env var or file name supplies the token. `CoreLlm.from_env(env=None)` = `NETTING_CORE_URL` (required, loopback IP-literal http, as today) + that token. `VoiceSessions._models()` builds a missing `llm` with `CoreLlm.from_env(os.environ)` (lazily, at session create); a failure keeps the existing clean 503 `voice_unavailable`.
- Revoked token: core answers 401, `CoreLlm` raises `CoreLlmError("core answered 401")`, the pipeline ends that turn without crashing (session stays, `/end` works); no token, history or text in errors, captions or logs.

## Tests (Lydia, written first)
- `core/test/nr2.test.ts` (30): setup token file (0600, atomic, scope `ai` only, idempotent, missing file, loose mode, symlink, revoke gives 401, no logging, no admin, option unset), config keys, `createConfiguredCore` against a loopback stub speech service.
- `install/test/nr2.test.ts` (8): speech unit credential and core URL, core bind for that URL, core has no secrets write access, secrets dir not chowned.
- `speech/tests/test_nr2_token.py` (15): `read_core_token`, `CoreLlm.from_env`, Bearer header from the file, 401 clean error, lazy real llm in `/voice/sessions`, revoked token mid-session, unit text.

## Host checks (TESTER-NOTES, Grant)
Real `systemctl` start order; `ls -l /var/lib/netting/speech-ai.token` is `-rw------- netting`; `journalctl -u netting-core -u netting-speech` holds no token; revoke `speech` in the hub Devices tab, next voice turn fails cleanly.
