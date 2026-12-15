# NR7 review r1 (Farengar, Team A reviewer; Grant-requested check of Irileth's handoff)

Verdict: CHANGES (4 small text fixes, no wrong number, no hygiene problem).

## Checked and correct
- Tests 2063 Vitest + 16 todo: reproduced (`pnpm vitest run`, 112 files passed, 1 skipped, hygiene and secrets scans green). pytest 359 comes from the NR6 row (speech venv not installed here, not re-run).
- Hardening 6.0 -> 1.6, 8.3 -> 1.6, 8.3 -> 1.4, 14 guide steps, Step 8.2 / 8.7 / 12 refs, ISSUES 43, 56-59, 61, 63-66 and NR1-NR6 row facts all match. Start 12:41Z = 6:41 AM Central is right. Cloudflare token (DNS Edit + Zone Read), router (reservation, 443/TCP, 3478/UDP, UPnP off, CGNAT) and dev PC items match GUIDE Steps 6-8. OPNsense 2026-12-14 claim matches the plan.
- Public repo: no real names, IPs, hosts or keys; only bracket placeholders.

## Fixes
1. HANDOFF "Ended 2026-12-15 ~8:15 AM Central": commit time is 14:06Z = 8:06 AM Central. Change to `~8:06 AM Central`.
2. "Router admin access (Nest Wifi Pro app)": GUIDE Step 6 says Home app. Change to `(Google Home app)`.
3. "A USB stick (8 GB or more)": the guide gives no size. Change to `A USB stick (8 GB or more, A)`.
4. Missing install-day items (GUIDE Steps 2, 5): "paper for the LUKS passphrase" -> `paper for the two LUKS recovery passphrases (system disk, data mirror)`; add `A monitor and keyboard for the Boxx, and a wired Ethernet cable to the router.`

Not verifiable here: "draft PR #22 updated" (PROGRESS NR7 row); Grant to confirm.
