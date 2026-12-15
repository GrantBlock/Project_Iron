# NR4 review, round 1

Farengar (Reviewer, Team A), 2026-12-15. Branch `netting/NR4-install-guide`. Reviewed `install/GUIDE.md` as Grant on install day, against the `.deb` sources under `install/host/`.

**Verdict: CHANGES** (5 must-fix, 8 nits). Tests: `pnpm vitest run` 105 files passed, 1 skipped, 1891 passed, 16 todo. `pnpm -r run build` green. Docs change is exactly one added line (a `>` pointer under the status line). Hygiene is clean: placeholders only, no real IPs, names or tokens.

Order is right: firmware, Ubuntu with LUKS root, NVIDIA and MOK, then the clevis bind, then the RAID key file, router, DNS and ddclient, Headscale, join, package, first-run, key rotation, reboot test. No lock-out found: the passphrase slot is kept, `update-initramfs` is run after the clevis bind and after crypttab, and PCR 7 only survives driver and kernel updates because MOK is enrolled first. The key rotation command matches the `.deb`: the script is `/usr/lib/netting/netting-headscale-key`, the unit has `ConditionPathExists=!/var/lib/netting/setup-done`, and the script refuses a non-empty key, so the `truncate` step is needed and correct.

## Must-fix

1. **Step 9 Check will fail on the real ACL.** `install/host/headscale/acl.json` has `"group:admin": []` and every `tagOwners` entry points at that group. With no member, Headscale will not honour `--advertise-tags tag:host`, so the host joins untagged and "shows ... with `tag:host`" is false. The same applies to PC and phone tags later. NR5 plans to fix `tagOwners`, but the guide must work today. Either add a Step 8 action (put `<admin>` in `group:admin` in `/etc/netting/headscale-acl.json`, restart `headscale`) or have the Step 9 key carry the tag (`headscale preauthkeys create --tags tag:host`) and say that. Check the exact flag and user syntax against the installed Headscale (A).
2. **Step 10 and 14 say `fail2ban` is `active`, but both jails point at `/var/log/headscale/headscale.log`.** Nothing in the package creates that file, and the Headscale template logs to the journal. fail2ban 1.0.x on 24.04 fails a jail whose logfile is missing, which can fail the reload in postinst and the Check. It also means the jail never sees events. This is a package issue (NT14), not a guide edit, so raise it in `ISSUES.md`. The guide needs an interim step or an explicit warning so the Check does not mislead.
3. **Step 8 has no command for Node 22 and no source for the `.deb`.** "Use the NodeSource repository (A)" gives Grant nothing to type, and the package `Depends: nodejs (>= 22)`, so the install fails without it. Give the NodeSource setup lines (if `nodesource.com` is not in the hygiene domain list, ask the Planner to add it, as with ISSUES 57). Also say where `netting-host_<version>_amd64.deb` comes from and how it reaches the host (CI artifact or local build, copied by `scp` or USB).
4. **Step 7 token permissions are likely too narrow.** ddclient's Cloudflare mode with `zone=` first looks up the zone id, which needs Zone, Zone, Read as well as Zone, DNS, Edit. As written the Check ("SUCCESS") probably fails. Add Zone Read, still limited to the one zone.
5. **Step 12.1 assumes a screen and browser on an Ubuntu Server host.** A server install has no desktop. Make the `ssh -L 8443:127.0.0.1:443` route from a PC the main path and the "host's own screen" the alternative. Mention the browser's certificate warning for the first-run page.

## Nits

1. Step 5: add `lsinitramfs /boot/initrd.img-$(uname -r) | grep -c netting-data.key` should print `0` to the Check. /boot is unencrypted, and the key file must not land in the initramfs.
2. Step 4.6: the slot is `-s 1` only if the installer used slot 0. Say to read the slot from `sudo clevis luks list`.
3. Step 2 uses the installer's LVM-on-LUKS, where SPEC §7.1 says Custom storage with LUKS and ext4. It is marked (A), but the Check should say `crypt` then `lvm` holding `/`.
4. Step 9.3 puts the pre-auth key on the command line (single use, 1 h, so low risk). Offer `--auth-key=file:<path>` or note it.
5. Steps 7 and 8 use `dig` (package `bind9-dnsutils`), which a server install may lack. Add it to Step 7's apt line.
6. Step 10: postinst enables `fail2ban` and reloads it. It does not start it. Reword "enables and starts".
7. Step 11 states five files still carry placeholders. Say "if" or "skip when the hashes are already pinned", so the step does not go stale.
8. The docs pointer line directly follows the status paragraph. Add a blank line before it so it renders as a separate note.

## Confirmed against the package

- Units, secret file names (five files, 0600), `core.env` content and mode, and the 127.0.0.1 and tailnet binds all match `postinst` and `netting-core.service`.
- Headscale `LoadCredential` needs `/etc/netting/secrets`, so installing the `.deb` in Step 8 is justified.
- The Step 14 list of seven units is right (`netting-headscale-key` is correctly absent).
- The `postinst` change is two message strings only ("GUIDE Step 9").
