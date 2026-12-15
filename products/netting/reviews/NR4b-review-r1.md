# NR4b review r1 (Farengar, Team A)

Verdict: PASS

Scope: `install/GUIDE.md` and `reports/NR4b-build.md` only (diff vs `netting/run`). No tests edited. `pnpm vitest run`: 1962 passed, 16 todo, 0 failed.

Checked against `netting/run`:
- Speech: `netting-speech.service` has `ConditionPathExists=/var/lib/netting/speech-ai.token`; `netting-speech.path` has `PathExists` on it and `Unit=netting-speech.service`; postinst enables and starts the path unit. Guide Steps 10, 11, 12, 14 match.
- Ports: the core unit binds `127.0.0.1:443`, the tailnet IP `:443` and `127.0.0.1:3800`. Speech uses `NETTING_CORE_URL=http://127.0.0.1:3800`. The Step 10 `ss` Check is concrete.
- `POST /setup/complete` (`firstRun.ts`, `server.ts`): loopback socket only, 415 without JSON, 409 `no_admin` without an admin, `ensureSpeechToken` then marker, `{"ok":true}` 200, a repeat is 200 and writes nothing. `netting-core-start` adds `--first-run` only while the marker is absent. Guide 12.5 matches, including the `-d '{}'` curl.
- Token: 0600 in `/var/lib/netting` (the StateDirectory). The Step 12 Check is concrete.
- The "no admin creation yet, stop and tell the Planner" note is honest. The `/setup` page is static and has no admin form, which the note covers.
- Step 5 Check prints `FOUND` or `absent` and gives a clear stop instruction.

Nits (no change required):
- The 12.3 list implies the page can do all of those items. It is static, so only the admin gap is called out.
- The token file is named without its full path (A, noted in the build report).
