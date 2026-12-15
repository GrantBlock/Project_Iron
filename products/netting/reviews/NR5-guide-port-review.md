# NR5 guide port review (Farengar, Reviewer Team A)

Scope: eb061d69 (NR5 squash on netting/run), `install/GUIDE.md` and `install/test/nr4-guide.test.ts`, against postinst, `headscale/acl.json`, `fail2ban/jail.d/netting.conf` and the two filters. ISSUES row 65.

**Verdict: CHANGES (4 small text fixes, no blockers; test change approved).**

`pnpm vitest run`: 111 files passed, 1 skipped; 2038 tests passed, 16 todo.

## Checked and correct
- Step 8.3: both jails use `backend = systemd`, `journalmatch = _SYSTEMD_UNIT=headscale.service`; no log file is needed. No stale `headscale.log`, `ISSUES 60` or "until NR5" text remains in the guide.
- Step 8.7: postinst reads `/etc/netting/headscale-admin-user`, accepts `[a-z0-9._-]+` with optional trailing `@`, and writes `name@` over `[admin-user]` in all three tagOwners (`tag:host`, `tag:pc`, `tag:phone`). The guide text matches. The `systemctl restart headscale` is needed because postinst only prints "restart headscale".
- Order of `dpkg-reconfigure` in 8.7 before the tailnet join: it works and exits 0. Without a tailnet IP, `tip` is empty, postinst prints two stderr lines (core.env not written), skips the core restart, and ends `exit 0`. A missing `tailscale` binary is also handled (`command -v`). The ACL substitution does not depend on the tailnet.
- Step 9.2 wording matches (owner = Step 8.7 user, used by `--tags tag:host`).
- Step 12.4: `/etc/netting/lan-subnet` plus reconfigure writes `jail.d/netting-lan.local` with `ignoreip` for both jails and runs `fail2ban-client reload`. Step 14 `get netting-headscale ignoreip` is valid and shows the LAN value.
- Test change is narrow: two paths added to the RUNTIME set, with a comment citing ISSUES 65. Nothing weakened.
- Placeholders only; no secrets.

## Fixes (exact text)

1. Step 8.7, add after the `<admin>` sentence, so the reader does not think the reconfigure failed:
   `Before Step 9 the host has no tailnet address, so `dpkg-reconfigure` prints "tailscale has no tailnet IPv4 address yet ... core.env not written". That is expected. It also re-runs the speech venv install, which can take a few minutes. It must finish without an error.`
2. Step 8.7 Check, add: `` `grep -c '<admin>@' /etc/netting/headscale-acl.json` prints `3`. ``
3. Step 10 Check, replace "`lists `netting-headscale` and `netting-tls-flood`, both reading the journal.`" with: "lists `netting-headscale` and `netting-tls-flood`; `sudo fail2ban-client status netting-headscale` shows `Journal matches: _SYSTEMD_UNIT=headscale.service`." (`status` alone does not show the backend.)
4. Step 12.4, add: `The package prints a warning and writes nothing if the value is not one IPv4 CIDR (prefix 8 to 32); it still exits 0. Check with `sudo fail2ban-client get netting-headscale ignoreip` (Step 14).`

## Notes for the Planner (not blocking)
- postinst line 172 says "GUIDE step 5"; it should say "Step 8.7". This is code (Hrongar), so log it for a later pass, not in this port.
- (A) Step 8.6/8.7: Headscale first starts with the `[admin-user]` placeholder owner in the ACL. If the installed Headscale rejects a policy with an unknown or malformed owner at startup, `systemctl enable --now headscale` fails before 8.7 can fix it. Not testable here. If Grant's install hits it, move the `echo ... | tee` and `dpkg-reconfigure` lines before `enable --now`, and keep `users create` after.
- `policy check --file` in Step 10 is marked (A) with a journal fallback; fine.
