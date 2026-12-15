# NR5 review, round 1 (Farengar, Reviewer Team A)

**Verdict: PASS** (no must-fix; three recommended follow-ups and a list of host checks for the Boxx).

Checked: diff `merge-base(netting/run)...HEAD` (3 commits: Lydia tests, Planner-approved test changes ISSUES 64, Hrongar build), ticket NR5, build note, ISSUES 64.
`pnpm vitest run`: 1993 passed, 16 todo, 0 failed. `pnpm -r run build`: OK. `systemd-analyze security --offline=yes` (systemd 255): core 1.6, speech 1.6, radicale 1.4 (build note matches). `systemd-analyze verify` shows no directive errors.

## Tests and hygiene
- Existing-test edits are exactly the ISSUES 64 list: nodejs `>= 22.13`; fail2ban test now requires `backend = systemd`, `journalmatch`, no `logpath` (stricter, not weaker); nr1 and nr2-path only add `NETTING_TEST_ROOT_OK` through `simEnv()`. No assertions removed. `simEnv`'s throw is unreachable (it sets both values itself); harmless nit.
- Public repo: only placeholders (`[admin-user]`, `[lan-subnet]`), no secrets or numbers. Extra keys beyond the ticket are marked Draft (not yet approved by Grant) in the build note.

## Units (will they run on the Boxx)
- Syscalls: `@system-service` includes `@resources` (mbind, sched_setaffinity, sched_setscheduler, set_mempolicy, move_pages) and io_uring_*; `~@privileged` removes only @chown, @clock, @module, @raw-io, @reboot, @swap, setuid/setgroups/capset/chroot and similar. None of that is used by node, uvicorn or torch as the `netting` user. Fine. Core has no child_process or worker use, so RestrictNamespaces is safe.
- AF: core binds fixed addresses (no `os.networkInterfaces`); CUDA uses AF_UNIX only (persistenced socket connect works on a read-only mount). glibc falls back if AF_NETLINK is refused. Fine.
- Core keeps CAP_NET_BIND_SERVICE as ambient and bounding; 443, tailnet IP and 127.0.0.1:3800 need no more. PrivateDevices fine for node.
- Empty CapabilityBoundingSet on speech and radicale is fine. ProtectProc=invisible does not hide `/proc/driver/nvidia`; ProtectKernelTunables only makes /proc/sys and /sys read-only, which CUDA tolerates.
- Radicale MemoryDenyWriteExecute=yes is Lydia's (A); host check only.

## Recommended follow-ups (not blocking; each needs a test or Planner decision)
1. **Speech GPU devices (highest Boxx risk).** `DeviceAllow=/dev/nvidia* rw` is a path glob that systemd expands against nodes existing when the unit starts, and `/dev/nvidia-uvm` and `/dev/nvidia-uvm-tools` are often created only on first CUDA use (nvidia-modprobe), which this unit cannot run (no caps, NoNewPrivileges, ProtectKernelModules). If uvm is absent at start, CUDA init fails with "no CUDA device". Mitigations: load the module at boot (`/etc/modules-load.d` `nvidia-uvm`, or nvidia-persistenced) and document it in GUIDE step 3, or add `DeviceAllow=char-nvidia* rw` and `char-nvidia-uvm rw` (the test regex currently allows `/dev/nvidia...` only, so this needs a Planner-approved test change). `/dev/nvidia-caps/*` is not matched by `*` (glob does not cross `/`); only MIG needs it, not an A4000. Covered by the glob if present at start: nvidiactl, nvidia0..n, nvidia-modeset.
2. **fail2ban filter vs journal lines.** With `backend = systemd` fail2ban feeds `<hostname> <ident>[pid]: <MESSAGE>`. The filter is `^\S+\s+WRN\s+auth failed:...` and will likely not match (after the hostname comes `headscale[pid]:`, not `WRN`); the tls-flood filter has the same shape. Suggest an optional prefix, e.g. `^(?:\S+\s+\S+\[\d+\]:\s+)?(?:\S+\s+)?WRN ...`, which keeps the ISO-prefix filter tests passing. The ticket already puts this on the host (`fail2ban-regex systemd-journal`), so not blocking, but until fixed the jails may never ban. fail2ban and Headscale are not installed here, so unverified.
3. **Headscale owner syntax.** Headscale 0.23+ policy parsing (v2) wants users as `name@`; plain `name` may fail to load and stop Headscale from starting. postinst writes plain `name`. Ticket leaves this as a host check; I suggest GUIDE step 5 say to run `headscale policy check` (or look at `journalctl -u headscale`) after the restart and, if it rejects the owner, put `name@` in `headscale-admin-user`... which postinst's `[a-z0-9._-]` check forbids. So either allow a trailing `@` in the validation (test change) or substitute `name@` by default. Planner to decide.

## postinst
- `NETTING_ROOT` ignored without `NETTING_TEST_ROOT_OK=1`; the string stays; `R` set before the case. OK.
- Secret generation: one node run, only missing files, `.tmp` then rename, mode 0600 with umask 077, chown root:root and chmod 0600 loop retained, a failing node still aborts under `set -e`. Never overwrites. OK.
- venv failure: warns, removes partial venv, skips pip and the speech restart and `.path` start, rest runs, exit 0. OK.
- core.env root:root 0600 on every configure including tailscale down. node < 22.13 warning only. OK.
- ACL: name limited to `[a-z0-9._-]+` so `sed` and JSON are safe (no `/`, `&`, quotes); missing or bad file leaves ACL as shipped with a warning; no placeholder means untouched; mode 0644. `acl.json` has no groups. OK.
- LAN: `is_lan_cidr` checks octets 0..255 without leading zeros, prefix 8..32; override `.local` written 0644 via tmp, stale removed first, shipped list repeated plus CIDR, both jail sections. `.local` overrides the `.conf` section values as intended. OK.

## Host checks for TESTER-NOTES (Grant, on the Boxx)
1. Speech: `nvidia-smi` then start `netting-speech`, load the CUDA model; check `ls -l /dev/nvidia*` includes `nvidia-uvm` before the unit starts (see follow-up 1); `journalctl -u netting-speech` shows no EPERM or "no CUDA".
2. Core: serves 443 on tailnet IP and 127.0.0.1, 3800 on loopback; no EPERM in journal.
3. Radicale starts and syncs with MemoryDenyWriteExecute.
4. `headscale policy check` (or restart) accepts the substituted owner; join with a `--tags tag:host` pre-auth key.
5. `fail2ban-regex systemd-journal /etc/fail2ban/filter.d/netting-headscale.conf` on a real failed-auth line; `fail2ban-client get netting-headscale ignoreip` shows the LAN CIDR.
6. `systemd-analyze security netting-core netting-speech radicale` with real users.
