# NT16 review r1 (Farengar)

**Branch:** `netting/NT16-handoff` @ 0c0f3ac8 (docs only) · **Verdict: PASS** (no CHANGES; nits below)

## Checked
- **PROGRESS vs reviews:** every task NT01-NT15 has a final review of PASS or APPROVE (NT04, NT09 say APPROVE). Two-round tasks in `reviews/` are NT05, NT06, NT08, NT10, NT11, NT12, NT14, NT15; PROGRESS and the HANDOFF "Run 1a result" list the same eight. NT01-NT04, NT07, NT09, NT13 are one round, as stated. NT16 row (Done, 16:20Z) matches the ticket.
- **HANDOFF "Run 1a result" and "For Grant":** board, test counts (1267 + 16 todo = the NT11 squash line, the latest), NA1 precondition and "Not in 1a" agree with PROGRESS, ISSUES 16, 29, 32 and the TESTER-NOTES. The "Next run" list is marked Draft (not yet approved by Grant). New "For Grant" bullets (NT08, NT11, NT12) are (A) defaults taken from ISSUES 31, 33-40; no decision, price, level or number of Grant's is changed, and the earlier lines are intact.
- **TESTER-NOTES:** every check carries an NA tag (NA1-NA16 all appear; NT08 is "(stretch)", NT12 "Burst A14"); the per-task table covers Headscale, GPU (`nvidia-smi`), Credential Manager, libsecret, clipboard flags, X11/Wayland, UltraVNC/x11vnc/wayvnc, websockify, Radicale, systemd/dpkg, resedit and Electron.
- **Public repo:** no real names, hosts, IPs or secrets; only placeholders (`[netting-host]`, `[headscale-url]`, `[pc-n]`), CGNAT/ULA ranges and a made-up `AKIA...` example.

## Factual errors
None.

## Nits (not blocking)
1. ISSUES 32 says the four 1169-test runs were "before the NT11/NT12 merge"; PROGRESS shows 1169 is the count after the NT12 squash (16:00Z) and before NT11 (16:10Z, 1267).
2. HANDOFF line "Run setup ... Parked" is historic and still lists NT08/NT11/NT12/NT16 as Open; it is dated, so fine, but a reader may miss that "Run 1a result" supersedes it.
3. HANDOFF PRs #21/#22 cannot be checked from the repo.
