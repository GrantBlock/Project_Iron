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
- `pnpm vitest run`: 105 files passed, 1 skipped; 1891 passed, 16 todo (nr4-guide 34/34, hygiene 8/8).
- `pnpm -r run build`: green.

## r2

Hrongar, 2026-12-15. Fixes for `reviews/NR4-review-r1.md` (Planner decisions).

- Must 1: Step 9 key carries the tag (`preauthkeys create --user <user-id> --tags tag:host --expiration 1h`, user ID vs name per Headscale version (A)); `tailscale up` has no `--advertise-tags`; Check shows `tag:host`. NR5 note on `tagOwners`; PC section notes the same workaround.
- Must 2: ISSUES 58 (fail2ban log file). Step 8.3 creates an empty `/var/log/headscale/headscale.log` before the package so fail2ban starts; Steps 10 and 14 say the jails ban nothing until NR5.
- Must 3: Step 8.1 NodeSource `setup_22.x` commands; Step 8.2 builds the `.deb` on a dev PC with the tests' `buildDeb` (`node --experimental-strip-types ...`, verified locally: writes `netting-host_<version>_amd64.deb`), `scp` to the host, `apt install`. Check names the file pattern. The hygiene tests allow no NodeSource or GitHub address in the guide, so both urls are `<...>` (ISSUES 60).
- Must 4: token rows Zone → DNS → Edit and Zone → Zone → Read, one zone.
- Must 5: Step 12 main path is the SSH tunnel to `127.0.0.1:443`. Finding: core serves plain HTTP on 443 today, so the url is `http://localhost:8443/setup` (ISSUES 59; `https` and one cert warning once TLS is wired).
- Nits 1–7 done. Nit 8 not possible: `nr4-guide.test.ts` allows exactly one added docs line (ISSUES 60).
- Tests unchanged. `pnpm vitest run`: 105 files passed, 1 skipped; 1891 passed, 16 todo. `pnpm -r run build`: green.

## r2b

Hrongar, 2026-12-15. ISSUES 61 lets the guide name `deb.nodesource.com` and `github.com`; fills the ISSUES 60 placeholders.

- Step 8.1: NodeSource Node 22 by their documented apt method: key from `deb.nodesource.com/gpgkey/nodesource-repo.gpg.key` dearmored to `/etc/apt/keyrings/nodesource.gpg`, sources line `node_22.x nodistro main` with `signed-by`, then `apt install nodejs`. No piped setup script.
- Step 8.2: `git clone https://github.com/grantblock/project_iron.git`, `cd project_iron/products/netting`; build command unchanged.
- Step 12.2: no local reverse proxy in front of core while first-run is on (NR2 review r2 nit 2).
- Tests unchanged. `pnpm vitest run`: 105 files passed, 1 skipped; 1891 passed, 16 todo. `pnpm -r run build`: green.
