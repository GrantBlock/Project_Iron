# Netting install guide

SPDX-License-Identifier: AGPL-3.0-only

Condensed from `SPEC.md` §7. Placeholders stay in brackets: `[headscale-url]` (the public dynamic-DNS name), `[netting-host]` (the host's tailnet name), `[lan-ip]`, `[pc-1]`. Check each tool's version on the day (A).

## 0. Router, power, backup (§7.0, §7.0b)
1. Reserve a fixed LAN address for the host (DHCP reservation).
2. Forward 443/TCP and 3478/UDP to that address. Nothing else. Turn UPnP off.
3. Check the router's WAN address is public, not CGNAT or private; if not, ask the ISP for a public IPv4.
4. Keep `[headscale-url]` updated: the router's dynamic-DNS client, or `ddclient` on the host.
5. UPS and backup drive: see §7.0b (Draft).

## 1. Host (§7.1)
1. **Disks.** Ubuntu Server 24.04, custom layout: system disk EFI + `/boot` + LUKS `/`; the two data disks as RAID 1 + LUKS at `/srv/netting`. TPM unlock with `clevis`; keep the passphrase offline. Check `cat /proc/mdstat` shows `[UU]`.
2. **Boot.** Linux first; power on after power loss.
3. **GPU.** `sudo ubuntu-drivers install`, reboot, `nvidia-smi`.
4. **Headscale and Netting packages.** Install Headscale's release `.deb` (do not start it yet), then `sudo apt install ./netting-host_<version>_amd64.deb`. As root, postinst creates the `netting` user, `/srv/netting` (0750) and `/etc/netting/secrets` (root, 0700), and generates each missing key there at 0600, never overwriting one: `ca.key`, `session-signing.key`, Headscale's `headscale-noise.key` and `headscale-derp.key`, and an empty `headscale-api.key`. Check with `sudo ls -l /etc/netting/secrets` (five files, `-rw-------`). The Headscale override passes the noise and DERP keys by `LoadCredential`.
5. **Configure and start Headscale.** `sudo cp /usr/share/netting/headscale-config.yaml.template /etc/headscale/config.yaml`, fill in `[headscale-url]`, `[lan-ip]` and `[tailnet-domain]` (embedded DERP, STUN 3478 and the ACL at `/etc/netting/headscale-acl.json` are already set). Then `sudo systemctl enable --now headscale` and `sudo headscale users create [admin-user]`, then record that name for the ACL: `echo [admin-user] | sudo tee /etc/netting/headscale-admin-user` (lower case, `a-z 0-9 . _ -` only, an optional trailing `@`). The ACL owner is written as `[admin-user]@`, the form Headscale 0.23+ expects; after the restart, `sudo headscale policy check --file /etc/netting/headscale-acl.json` (or `journalctl -u headscale`) confirms it loads. `dpkg-reconfigure netting-host` (step 7) puts it into `/etc/netting/headscale-acl.json` as the owner of `tag:host`, `tag:pc` and `tag:phone`; restart Headscale after that.
6. **Headscale API key for core.** `sudo systemctl start netting-headscale-key` runs `headscale apikeys create` once and writes it to `/etc/netting/secrets/headscale-api.key` (0600). It runs at boot too until first-run completes, and never replaces a non-empty key. Check: `sudo test -s /etc/netting/secrets/headscale-api.key && echo ok`. To rotate: `sudo headscale apikeys expire --prefix <prefix>`, empty the file, start the unit again.
7. **Join the host.** Install the Tailscale client from its official site, make a single-use key (`sudo headscale preauthkeys create --user <user-id> --expiration 1h --tags tag:host`), then `sudo tailscale up --login-server https://[headscale-url] --authkey <key> --advertise-tags tag:host`. Then `sudo dpkg-reconfigure netting-host`: it writes `/etc/netting/core.env` from the tailnet address and starts `netting-core`, which binds that address and 127.0.0.1 on 443, plus 127.0.0.1:3800 (plain HTTP, loopback only) for the local speech service.
8. **First-run setup (D5).** On the host's own screen open `https://127.0.0.1/setup`, or from a PC `ssh -L 8443:127.0.0.1:443 <host>` and open `https://localhost:8443/setup`. The page answers loopback only, and only until setup completes: core then writes `/var/lib/netting/setup-done` and `/setup` is gone (restarting core does not bring it back). Setup ends with `POST /setup/complete` (loopback only, JSON body `{}`; the page calls it, or `curl -sk -X POST -H 'content-type: application/json' -d '{}' https://127.0.0.1/setup/complete`), which writes the speech token and the marker; it answers 409 until the admin user exists. Create the admin user, confirm the CA, confirm the data disk, set the AI service and its key (into the secret store), download the speech models, turn on the fail2ban jail. fail2ban never bans loopback or the tailnet (`100.64.0.0/10`); to also never ban your LAN, write its subnet (one IPv4 CIDR, e.g. `[lan-subnet]`) with `echo [lan-subnet] | sudo tee /etc/netting/lan-subnet` and run `sudo dpkg-reconfigure netting-host`; do not edit the jail file.
9. **Check.** The hub's Services tab is all green. Reboot and check again (NA1).

Removing `netting-host` stops and disables its services and Radicale; data, the `netting` user and `/etc/netting/secrets` are kept, also on purge.

## 2. Each PC (§7.2)
1. Hub: **Add device -> PC**. Note the pairing code and the single-use Headscale key.
2. Join the tailnet: `tailscale up --login-server https://[headscale-url] --authkey <key> --advertise-tags tag:pc`.
3. Download the Agent from `https://[netting-host]/install` (tailnet only). Windows: the offline installer (resedit route, no Wine). Linux: `sudo apt install ./netting-agent_<version>_amd64.deb`.
4. Agree to trust the Netting CA when asked, then enter the pairing code. The token goes to Credential Manager or libsecret.
5. Agent settings: clip capture on, no authorized folders, VNC on request off (A).
6. Open each app once and allow it in the Agent.
7. **Check.** The PC shows online in the hub within 5 s (NA16 for install and uninstall).

## 3. Phone and iPad (§7.3)
1. Tailscale app, custom control server `https://[headscale-url]`.
2. Scan the hub's QR (`tag:phone`).
3. Install and fully trust the Netting CA profile.
4. Open `https://[netting-host]/hoard/`, scan the pairing code, name the phone.

## 4. Desktop browser (§7.4)
A tailnet PC with the CA trusted opens `https://[netting-host]/` and pairs with a code as a `browser` device.

## What the ACL allows (§6)
- `tag:phone` -> `tag:host:443` only.
- `tag:pc` -> `tag:host:443`; VNC to another PC only while a remote session is live (core adds the rule).
- `tag:host` -> every PC. Nothing reaches a phone.
