# NR5 build: host hardening (Hrongar)

Branch `netting/NR5-host-hardening`. Ticket: `tickets/NR5.md`, ISSUES 64. Tests not edited.

## What changed
- Units (`install/host/systemd/`): core, speech and radicale add `RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6`, `ProtectKernelTunables/Modules/Logs`, `ProtectControlGroups`, `ProtectClock`, `ProtectHostname`, `ProtectProc=invisible`, `RestrictNamespaces`, `LockPersonality`, `RestrictRealtime`, `RestrictSUIDSGID`, `RemoveIPC`, `SystemCallArchitectures=native`, `SystemCallFilter=@system-service` plus `~@privileged`, `SystemCallErrorNumber=EPERM`. Core and radicale: `PrivateDevices=yes`. Speech: `DevicePolicy=closed`, `DeviceAllow=/dev/nvidia* rw`. Radicale: `MemoryDenyWriteExecute=yes`. Speech and radicale: empty `CapabilityBoundingSet`. Core keeps `CAP_NET_BIND_SERVICE` only.
- `acl.json`: no groups; every tag owned by `[admin-user]`.
- fail2ban jails: `backend = systemd`, `journalmatch = _SYSTEMD_UNIT=headscale.service`, no logpath; `ignoreip = 127.0.0.1/8 ::1 100.64.0.0/10`.
- postinst: `NETTING_ROOT` only with `NETTING_TEST_ROOT_OK=1`; node < 22.13 warning; venv failure warns, speech not started, rest continues; core.env `root:root 0600` every configure; ACL substitution from `/etc/netting/headscale-admin-user`; `jail.d/netting-lan.local` from `/etc/netting/lan-subnet` (stale removed). The four key generations now run in one node process (same `[ -f ] ||` guards), because the 24-run malformed-CIDR test hit vitest's 5 s timeout under full-suite load.
- control: `nodejs (>= 22.13)`. GUIDE steps 5, 7, 8.

## Exposure (`systemd-analyze security --offline=yes`, systemd 255)
| Unit | Before | After |
|---|---|---|
| netting-core | 6.0 MEDIUM | 1.6 OK |
| netting-speech | 8.3 EXPOSED | 1.6 OK |
| radicale | 8.3 EXPOSED | 1.4 OK |

## (A)
- Core gets no `AF_NETLINK`: core binds fixed addresses and never calls `os.networkInterfaces()`.
- `~@privileged` denied; `@resources` left allowed (CUDA and libuv use affinity and limits calls).
- Extra keys beyond the ticket list (`ProtectClock`, `ProtectHostname`, `ProtectProc`, `RestrictNamespaces`, `RemoveIPC`, `SystemCallArchitectures`, empty bounding set on speech and radicale) are Draft (not yet approved by Grant).
- An invalid venv is removed so the next `dpkg-reconfigure` retries it.

## Results
- `pnpm vitest run`: 1993 passed, 16 todo, 0 failed (run twice). `pnpm -r run build`: OK.

## Host checks (Boxx)
- All three units start; `journalctl` shows no EPERM from the syscall filter (widen with the named call, not by dropping `@system-service`). Core serves 443 (tailnet bind works without `AF_NETLINK`). Speech loads CUDA under `DevicePolicy=closed` (add `/dev/nvidia-uvm`, `/dev/nvidiactl`, `/dev/nvidia-caps/*` if the glob misses one). Radicale runs with `MemoryDenyWriteExecute`.
- `headscale policy check` accepts the substituted owner (`name` or `name@`, version-dependent).
- `fail2ban-regex systemd-journal ...netting-headscale.conf` matches a real line (filter regex starts `^\S+\s+`; journal messages may need that prefix adjusted). `fail2ban-client get netting-headscale ignoreip` shows the LAN subnet.
