# NR4 build report — one install guide

Hrongar (Coder, Team A), 2026-12-15. Branch `netting/NR4-install-guide`.

## Done
- `install/GUIDE.md` rewritten as the one guide: 14 `## Step N.` steps, each with a **Check**: firmware, Ubuntu 24.04 (§7.1 layout), NVIDIA (MOK) before clevis, clevis TPM2, RAID key file + crypttab, router (Nest Wifi Pro (A), OPNsense later), Cloudflare DNS + ddclient (one-zone token, `/etc/ddclient.conf` 0600, host only), Headscale (`<name>.internal`), join, netting-host package, speech model hashes (ISSUES 43), first-run, key rotation (`sudo /usr/lib/netting/netting-headscale-key`, replaces old step 6), reboot test (NA1). PC, phone, browser and ACL sections kept under non-step headings.
- `docs/setup/netting-host-install.md`: one pointer line under the status line.
- `install/host/debian/postinst`: two message strings "GUIDE step 6" -> "GUIDE Step 9" (the join step's new number).

## Assumptions and flags (for the Planner)
- (A) The `netting-host` `.deb` is installed in Step 8 (Headscale), not Step 10: Headscale's override loads its noise/DERP keys from `/etc/netting/secrets`, which postinst creates. Step 10 explains postinst and runs `dpkg-reconfigure netting-host` once the tailnet IP exists.
- (A) The control file needs `nodejs (>= 22)`; Ubuntu 24.04 ships an older one. The guide says to add NodeSource Node 22 first.
- (A) The data mirror is built after install with mdadm/cryptsetup (Step 5), not in the Ubuntu installer; key file at `/etc/cryptsetup-keys.d/netting-data.key`.
- (A) Hairpin: if `tailscale up` hangs on the host, map `[lan-ip] [headscale-url]` in `/etc/hosts`.
- Installer, Home app, Cloudflare and ddclient menu/field names are (A), to check on the day.

## Results
- `pnpm vitest run`: 105 files passed, 1 skipped; 1891 passed, 16 todo (nr4-guide 32/32 incl. the 27 new, hygiene green).
- `pnpm -r run build`: green.
