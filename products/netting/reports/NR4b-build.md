# NR4b build: align install/GUIDE.md with NR2 (Hrongar)

Branch `netting/NR4b-guide-nr2` (on `netting/run`). Source: Lydia's list in `reports/NR4-build.md` Retest, NR2 r1/r1b/r2.

## What changed (install/GUIDE.md only)
- Step 5 Check: `grep -q ... && echo FOUND || echo absent` prints `absent` (no exit-1 on success; Lydia nit).
- Step 10: postinst enables speech and `netting-speech.path`, does not start speech (skipped, "start condition unmet", until the token exists); core also binds `127.0.0.1:3800`. Check: `is-active netting-core radicale fail2ban netting-speech.path` four times `active`, `netting-speech` `inactive`; `ss` adds `127.0.0.1:3800`, loopback only.
- Step 11 Check: model download does not use the speech token; speech runs only after Step 12.
- Step 12: known gap (no production first-admin creation): stop and tell the Planner. New 12.5: `curl -X POST ... -d '{}' http://127.0.0.1:443/setup/complete` (plain HTTP, ISSUES 61), `200`, `409 no_admin` meaning. Token, then `setup-done`; path unit starts speech. Check: token 0600 `netting`, `netting-speech` active, `/setup` 404.
- Step 14: speech `active` only after Step 12.

## (A) / for Lydia
- The guide names the token as `speech-ai.token` in `/var/lib/netting` (checked with `sudo ls -l /var/lib/netting`), not the full path: `nr4-guide.test.ts` RUNTIME set lacks `/var/lib/netting/speech-ai.token`, and tests are not edited. Adding it to RUNTIME would allow the full path.
- `0.0.0.0` is not allowed in GUIDE.md (hygiene tests), so the `ss` check says "not a wildcard `*:3800`".

## Results
- `pnpm vitest run`: 1962 passed, 16 todo, 0 failed. `pnpm -r run build`: OK.
- Host checks open (Boxx): TESTER-NOTES "Run 2 NR2 host check" and "Run 2 NR4 host check".

## Retest
Lydia (Tester, Team A), 2026-12-15, branch `netting/NR4b-guide-nr2` at 5cdf5f2f. PASS.
- `pnpm vitest run` x2: 109 files passed, 1 skipped; 1962 passed, 16 todo, 0 failed, both times. No flake.
- Guide Steps 10-14 read against the NR2 list and the code: `netting-speech.service` `ConditionPathExists=/var/lib/netting/speech-ai.token`, `netting-speech.path` `PathExists`/`Unit=`; core 127.0.0.1:3800; `POST /setup/complete` (`firstRun.ts`: 409 `no_admin`, 200 `{"ok":true}`); reboot Check says speech is `active` only after Step 12. All match; every Check concrete.
- TESTER-NOTES "Run 2 NR4 host check" updated for Steps 5, 10, 12, 14. Host checks on the Boxx not run (cloud container), still open.
