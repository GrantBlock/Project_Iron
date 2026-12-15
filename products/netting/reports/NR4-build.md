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
- Must 2: ISSUES 60 (fail2ban log file). Step 8.3 creates an empty `/var/log/headscale/headscale.log` before the package so fail2ban starts; Steps 10 and 14 say the jails ban nothing until NR5.
- Must 3: Step 8.1 NodeSource `setup_22.x` commands; Step 8.2 builds the `.deb` on a dev PC with the tests' `buildDeb` (`node --experimental-strip-types ...`, verified locally: writes `netting-host_<version>_amd64.deb`), `scp` to the host, `apt install`. Check names the file pattern. The hygiene tests allow no NodeSource or GitHub address in the guide, so both urls are `<...>` (ISSUES 62).
- Must 4: token rows Zone → DNS → Edit and Zone → Zone → Read, one zone.
- Must 5: Step 12 main path is the SSH tunnel to `127.0.0.1:443`. Finding: core serves plain HTTP on 443 today, so the url is `http://localhost:8443/setup` (ISSUES 61; `https` and one cert warning once TLS is wired).
- Nits 1–7 done. Nit 8 not possible: `nr4-guide.test.ts` allows exactly one added docs line (ISSUES 62).
- Tests unchanged. `pnpm vitest run`: 105 files passed, 1 skipped; 1891 passed, 16 todo. `pnpm -r run build`: green.

## r2b

Hrongar, 2026-12-15. ISSUES 63 lets the guide name `deb.nodesource.com` and `github.com`; fills the ISSUES 62 placeholders.

- Step 8.1: NodeSource Node 22 by their documented apt method: key from `deb.nodesource.com/gpgkey/nodesource-repo.gpg.key` dearmored to `/etc/apt/keyrings/nodesource.gpg`, sources line `node_22.x nodistro main` with `signed-by`, then `apt install nodejs`. No piped setup script.
- Step 8.2: `git clone https://github.com/grantblock/project_iron.git`, `cd project_iron/products/netting`; build command unchanged.
- Step 12.2: no local reverse proxy in front of core while first-run is on (NR2 review r2 nit 2).
- Tests unchanged. `pnpm vitest run`: 105 files passed, 1 skipped; 1891 passed, 16 todo. `pnpm -r run build`: green.

## Retest

Lydia (Tester, Team A), 2026-12-15, branch `netting/NR4-install-guide` at 92c351da (after review r2 and the Planner's fix).

- `pnpm vitest run` x3: 105 files passed, 1 skipped; 1891 passed, 16 todo, every time. `pnpm -r run build`: green. No flake.
- Review r2 must-fix resolved: Step 12 line 233 (`curl -s http://127.0.0.1:443/setup | grep -c 'Netting setup'`) and the Check on line 240 (`... http://127.0.0.1:443/setup` prints `404`) both use port 443. ISSUES rows 59-63 are consistent with the guide's references (60 fail2ban, 61 plain HTTP, 63 NodeSource).
- Read end to end: every Check is concrete (a command with an expected output, or a visible state). Nits only: Step 5 Check `grep -c ... prints 0` exits 1 (harmless); Step 8 installs the Netting package before a tailnet address exists, which Step 10 acknowledges.
- Host check on the Boxx not run (cloud container, no hardware). Ticks left open in `TESTER-NOTES.md`, "Run 2 NR4 host check".

### Lines that change when NR2 (netting/run) is merged in (for the Planner; not edited)
NR2: netting-speech starts only after first-run writes `/var/lib/netting/speech-ai.token` (`netting-speech.path`); new `POST /setup/complete`; core also binds loopback `127.0.0.1:3800`.
- Line 212 (Step 10 body): "enables core, speech, Radicale and fail2ban; starts core, speech and Radicale" and "Core binds the tailnet address and 127.0.0.1 on 443 only". Speech is no longer started by the package; add the 127.0.0.1:3800 bind.
- Line 219 (Step 10 Check): `systemctl is-active netting-core netting-speech radicale fail2ban` shows `active` four times. Wrong: netting-speech is not active before Step 12 (expect `inactive`; the `netting-speech.path` unit `active (waiting)`). Also the `ss -ltnp | grep :443` clause needs 127.0.0.1:3800 added.
- Line 235 (Step 12.3): the AI service key step is what writes `speech-ai.token`; say that it starts speech, and where `/setup/complete` fits.
- Line 233 and 240: check the `/setup` curl and the tunnel target still hold if setup moves to 3800.
- Line 238: "When setup completes, core writes `setup-done`": confirm it is `POST /setup/complete` that writes it.
- Line 228 (Step 11 Check): "the model download in Step 12 finishes": speech cannot download models before the token exists; confirm the order.
- Line 264 (Step 14): `netting-speech` active seven times is right only after Step 12 wrote the token.
