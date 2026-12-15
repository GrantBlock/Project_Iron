# NR5 review, round 2 (Farengar, Reviewer Team A)

**Verdict: PASS** (no must-fix). Reviewed commit 9762bd04 (since ee6f0df8).
`pnpm vitest run`: 2004 passed, 16 todo, 0 failed. `pnpm -r run build`: OK. Existing tests not edited (only the new `nr5-r2.test.ts`, 12 tests, added).

## Findings
- **nvidia-uvm.** `modules-load.d/netting-nvidia.conf` holds only `nvidia-uvm`; shipped 0644 and listed in conffiles, test checks both. Speech keeps `DeviceAllow=/dev/nvidia* rw` (no test change needed). systemd-modules-load runs in sysinit, before the unit. Residual risk (host check only): loading the module does not on every driver version create the `/dev/nvidia-uvm` node (older stacks need udev rules or nvidia-modprobe); verify after reboot.
- **fail2ban regexes.** Both have one optional anchored prefix group plus a single `.*`; I timed 20-30k-character adversarial lines at under 1 ms, so no ReDoS. Headscale: `INF`/other-WRN lines and "auth failed" inside an INF message do not match; `<HOST>` is the only capture and sits on `remote_addr=`. Prefix `<host> headscale[pid]:` is what fail2ban's systemd backend hands the filter after stripping its own date, so r1 follow-up 2 is addressed. TLS filter: `(?:.*\s)?` needs whitespace or line start before `http:`, so no `xhttp:` match. Nit (no action): the filters still trust message content, as before; `.*remote_addr=` could be fed by an attacker-chosen auth-failure reason. Pre-existing and low risk (ban of a chosen address needs control of the logged reason).
- **Admin user / ACL.** Validation strips one trailing `@` then requires `[a-z0-9._-]+` under `LC_ALL=C`, so `@`, `a@b`, `@bob`, `bob@@`, `Bob@` are refused (tested; ACL left unchanged, warning). Output is always `name@`, never `@@`. Characters allowed cannot break `sed` replacement or JSON (no `/ & \ "`). ACL stays valid JSON, mode 0644, tmp then mv.
- **GUIDE step 5.** Placeholders only (`[admin-user]`), names `headscale policy check --file`; no secrets or numbers. The `@` ownership form is marked (A) in the build note.
- Lane and public-repo rules respected.

## Host checks for Grant (Boxx)
1. After reboot `ls -l /dev/nvidia-uvm` exists before `netting-speech` starts; a CUDA call works.
2. `sudo headscale policy check --file /etc/netting/headscale-acl.json` accepts `name@`.
3. `fail2ban-regex systemd-journal /etc/fail2ban/filter.d/netting-headscale.conf` (and tls-flood) on real lines.
