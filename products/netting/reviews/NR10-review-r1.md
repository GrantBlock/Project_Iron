# NR10 review r1 (Farengar, Reviewer Team A, 2026-12-16)

**Verdict: CHANGES** (3 must-fix text edits, 2 notes). Docs only (`HANDOFF.md`, `PROGRESS.md`); no code or tests touched.

Checked: `pnpm vitest run` 2135 passed, 16 todo, 0 failed (116 files passed, 1 skipped) matches the handoff and NR9 row. NR8 row 2108 + 16 matches `reports/NR8-build.md` and `reviews/NR8-review-r1.md`. Pytest 359 is taken from `reports/NR9-build.md` (speech venv not re-run here). Pairing-code facts (10 min, hashed, never logged, loopback, New code, Finish writes token then `setup-done`) match `tickets/NR8.md`, the NR8 report and guide Step 12. TLS facts (90 d leaf, SANs incl. localhost, 3800 plain loopback, `/ca.crt`, `tailscale status --json`) match `reports/NR9-build.md`, `reviews/NR9-review-r1.md` and guide Step 10 and 12. ISSUES 67-70 exist. TESTER-NOTES Run 2b NR8 and NR9 host checks exist. Hygiene: only placeholders (`[netting-host]`, `<admin>`); no real names, IPs or keys.

## Must fix
1. **ISSUES 61 is not resolved.** `ISSUES.md` row 61 still says "Open (row 59 on the NR4 task branch ...)", but HANDOFF "NR9 core TLS" says "ISSUES 61 resolved". Fix: set row 61 status to `Resolved (Planner, NR9 2026-12-16: core serves HTTPS from its private CA)`. Otherwise change the HANDOFF text to "ISSUES 61 answered by NR9 (row still to be marked Resolved)".
2. **Wrong issue cite.** HANDOFF "Planner decisions": "pairing-code admin instead of a password (ISSUES 67-69)". ISSUES 67 is the `docs/` test fix. Replace with `(ISSUES 68-69)`.
3. **Missing follow-up (NR9-d) and missing host checks.** HANDOFF "Follow-ups" lists no mode check, no timeouts, long CN, but not the NR9-d / review item 3 point: without a valid tailnet name core does not start, so loopback 3800 and speech are down too. Replace the Follow-ups line with:
   `- **Follow-ups (not blocking):** no connection timeouts on the TLS listeners; no mode check on `ca.key`; leaf CN can exceed 64 characters; no explicit chmod on an existing `<dataDir>/tls`; no tailnet name means core, 3800 and speech do not start (NR9-d, Planner to decide). Listed in `TESTER-NOTES.md`.`
   Also add to "For Grant: install day", after Blockers left: `- **Host checks open (Boxx):** all items under TESTER-NOTES "Run 2b NR8 host check" and "Run 2b NR9 host check"; nothing was run on real hardware.` In "Still open" add `NR9-d (core without a tailnet name)`.

## Notes for Grant
- **Cross-review rule:** `agents/teams.md` makes Carlotta (Team B) review Team A work. NR8 and NR9 are Team A and were reviewed by Farengar (Team A); the handoff says "Farengar reviews" without saying so. Add one line to the Board bullet: `Reviews were done by Farengar (Team A) on Team A code, not by Carlotta; Grant to accept or order a Team B re-review.`
- `PR #27` and `issue #2` could not be checked from the branch.
