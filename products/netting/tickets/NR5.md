# NR5 — Install and host follow-ups

**Level:** Must · **Branch:** `netting/NR5-host-hardening` (from `netting/run`) · **Order:** after NT17 in Run 2.

## Task (RUN2 row NR5, Planner scope)
1. **systemd hardening** on `netting-core`, `netting-speech`, `radicale`.
2. **Headscale ACL:** `tagOwners` owned by a real admin user, not an empty `group:admin`; tags through pre-auth keys.
3. **fail2ban:** jails read the journal, not `/var/log/headscale/headscale.log`; `ignoreip` gets the LAN subnet from setup.
4. **NR1 review nits:** `NETTING_ROOT` guard, venv failure non-fatal, core.env 0600 on every configure, node version.

## (A) Assumptions (Planner defaults; Grant has not approved the names)
- Hardening keys per unit: `RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6` (core may add `AF_NETLINK` only with a `#` comment naming AF_NETLINK, e.g. `os.networkInterfaces()`; speech and radicale exactly the three), `ProtectKernelTunables/Modules/Logs=yes`, `ProtectControlGroups=yes`, `SystemCallFilter=@system-service`, `SystemCallErrorNumber=EPERM`, `LockPersonality=yes`, `RestrictRealtime=yes`, `RestrictSUIDSGID=yes`. Earlier keys stay.
- `PrivateDevices=yes` on core and radicale. Speech: no `PrivateDevices`; `DevicePolicy=closed` plus `DeviceAllow=/dev/nvidia* rw` (and other `/dev/nvidia...` entries only).
- `MemoryDenyWriteExecute`: absent or off on core and speech (node and python JIT). **Radicale `yes` is Lydia's (A)** (plain CPython, no JIT; Planner may relax the test if Radicale breaks on the Boxx).
- ACL: shipped `acl.json` has no `groups` and no `group:`; each of `tag:host`, `tag:pc`, `tag:phone` is owned by exactly the placeholder `[admin-user]`. postinst replaces it in `/etc/netting/headscale-acl.json` with the (single-line, `[a-z0-9._-]+`) name from `/etc/netting/headscale-admin-user`. The owner may be `name` or `name@` (Headscale's syntax depends on the version; host check). A bad or missing name leaves the file as shipped, prints a warning naming `headscale-admin-user`, exit 0. No placeholder in the file means postinst leaves it alone (admin edits and re-runs are safe). Mode stays 0644. GUIDE: write `headscale-admin-user` after `headscale users create`, and `preauthkeys create ... --tags tag:host`.
- fail2ban: both jails `backend = systemd`, `journalmatch = _SYSTEMD_UNIT=headscale.service`, no `logpath`; shipped `ignoreip = 127.0.0.1/8 ::1 100.64.0.0/10` (the tailnet range stays, per r2 test and GUIDE). postinst reads `/etc/netting/lan-subnet` (one IPv4 CIDR, prefix 8..32, no leading zeros, nothing else on the line or file) and writes `/etc/fail2ban/jail.d/netting-lan.local` (not a conffile, 0644) with `[netting-headscale]` and `[netting-tls-flood]` `ignoreip` = the shipped list plus the CIDR, then reloads fail2ban. Absent or invalid file: no override (a stale one is removed); invalid prints a warning naming `lan-subnet`; exit 0. GUIDE tells the user to write that file instead of editing the jail.
- postinst: `NETTING_ROOT` is honoured only when `NETTING_TEST_ROOT_OK=1` (string still contains `NETTING_ROOT`; `R` is resolved before the main `case "$1" in configure)`). `python3 -m venv` failing warns (names venv and `dpkg-reconfigure netting-host`), exits 0, does not start or restart `netting-speech.service` or `.path`; everything else still runs and units are still enabled. An existing `core.env` is `chown root:root` and `chmod 0600` on every configure, including when tailscale is down. `node --version` below 22.13 prints a warning naming node, the version and 22.13 (exit 0). control: `nodejs (>= 22.13)` (pending Grant).

## Tests (Lydia, written first): `install/test/nr5.test.ts` (65, 47 fail before the build)
Hardening keys per unit (15), devices and MDWE (5), `systemd-analyze` exposure (3), ACL file (3), ACL substitution in postinst (7), GUIDE (3), fail2ban jail and override (10), NETTING_ROOT guard (5), venv failure (4), core.env mode (4), node version (4), harness sanity (1). The 18 that pass now are the regression guards and negative cases that hold today.

## Existing tests that conflict (not edited; Planner/Coder must update with the build)
- `install/test/nr1.test.ts` line 97: expects `nodejs \(>= 22\)`; NR5 wants `>= 22.13`.
- `install/test/fail2ban.test.ts` line 30: every jail needs a `logpath` under `/var/log` or `/run`; NR5 jails have none (journal).
- `install/test/nr1.test.ts` `install()` and `install/test/nr2-path.test.ts` `run()` set only `NETTING_ROOT`; once the guard lands both must also set `NETTING_TEST_ROOT_OK=1`, or they run against the real filesystem. Update these first when building the guard.

## Static exposure estimate (A) and numbers
`systemd-analyze` 255 is installed here: `systemd-analyze security --offline=yes --no-pager <unit file>`.
| Unit | Before NR5 | After (target) |
|---|---|---|
| netting-core | 6.0 MEDIUM | lower (test fails otherwise) |
| netting-speech | 8.3 EXPOSED | lower |
| radicale | 8.3 EXPOSED | lower |
The test asserts strictly lower than before per unit, and skips where `systemd-analyze` cannot run. The Coder records the after numbers in the build note. Estimate with all keys above: core about 3 to 4, speech about 4 to 5 (GPU devices stay open), radicale about 2 to 3.

## Host checks (add to TESTER-NOTES, Grant, on the Boxx)
- `systemd-analyze security netting-core netting-speech radicale` (real, with users); all three units start with the new keys. In particular: speech loads the CUDA model on the A4000 under `DevicePolicy=closed` (add `/dev/nvidia-uvm`, `/dev/nvidiactl`, `/dev/nvidia-caps/*` if the glob misses any); core serves 443 and the `AF_NETLINK` need (tailnet bind, `os.networkInterfaces`); Radicale works with `MemoryDenyWriteExecute`; no `journalctl` line shows an EPERM from the syscall filter (if one does, widen with `@resources` or the named call, not `@system-service` removal).
- Headscale accepts the substituted ACL (`headscale policy check` or restart): owner syntax `name` or `name@` for the installed version; a node joined with `--tags tag:host` pre-auth key is accepted.
- `fail2ban-client status netting-headscale` shows the journal backend; `fail2ban-regex systemd-journal /etc/fail2ban/filter.d/netting-headscale.conf` matches a real failed-auth line (journal lines have no ISO prefix, so the filter regex may need its `^\S+\s+` start adjusted: the existing filter tests use ISO prefixes and are unchanged here, so the Coder checks this on the host). `fail2ban-client get netting-headscale ignoreip` lists the LAN subnet after setup.
