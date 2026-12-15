# NR4 — One install guide (`install/GUIDE.md`)

**Level:** Must · **Branch:** `netting/NR4-install-guide` · **Run:** 2 · Source: `RUN2.md` row NR4 and "Host facts the guide must use", `SPEC.md` §7.0–7.1, `TESTER-NOTES.md` Known follow-ups (GUIDE step 6).

## Task (RUN2 row)
`install/GUIDE.md` becomes the one install guide: numbered steps, each with a **Check**. `docs/setup/netting-host-install.md` (Dec 12 Draft) gets one pointer line; nothing else in `docs/` changes.

## Contract for the Coder (`install/GUIDE.md`, one added line in the Draft)
- **Steps** are level-2 headings `## Step N. Title`, N = 1.. in sequence. Each step body has a line starting `**Check**` (a list bullet is fine). Other material (each PC, phone, ACL) goes under headings that are not `Step N`. A step title must match exactly one section below (keywords in brackets), so do not put another section's keyword in a title (e.g. "Join" only in the join step).
- **Order (titles):** firmware [firmware|BIOS|UEFI] → Ubuntu [ubuntu] → NVIDIA [nvidia] → clevis [clevis] → RAID key file [raid…key|key file] → router [router] → Cloudflare DNS [cloudflare|dns] → Headscale [headscale] → join [join] → the `.deb` [.deb|netting-host] → first-run [first-run] → reboot test [reboot], which is the last step. Firmware is step 1. No `clevis luks bind` before the NVIDIA step.
- **Content per section:** see `install/test/nr4-guide.test.ts` (firmware: update first, TPM/PTT, Secure Boot, power on after AC loss; Ubuntu 24.04 with 500 GB EFI, /boot, LUKS /, two 1 TB NVMe md RAID 1 + LUKS + ext4 at /srv/netting, key file on the system disk; NVIDIA with MOK enrolment and `nvidia-smi`; clevis TPM2 + initramfs + passphrase offline; crypttab key file and `/proc/mdstat` `[UU]`; router with DHCP reservation, 443/TCP + 3478/UDP, UPnP off, CGNAT, Nest Wifi Pro (A) and OPNsense; Cloudflare A record, DNS only / grey cloud, no AAAA, CAA `letsencrypt.org`, `ddclient` with an API token limited to one zone kept only on the host, `/etc/ddclient.conf` mode 0600; Headscale template, `[tailnet-domain]` as a `<name>.internal` pick; `tailscale up … tag:host`; `apt install ./netting-host_…`, `dpkg-reconfigure netting-host`; `/setup` on 127.0.0.1 and `setup-done`; reboot test).
- **Key rotation** (fixes old step 6): `sudo /usr/lib/netting/netting-headscale-key` as root after setup (the unit is skipped once `/var/lib/netting/setup-done` exists), then `headscale apikeys expire`. Never `systemctl start netting-headscale-key`.
- **Hygiene:** only `[headscale-url]`, `[tailnet-domain]`, `[lan-ip]`, `[public-ip]`, `[lan-subnet]`, `[netting-host]`, `[pc-1]` in brackets; IPv4 only 127.0.0.1 or 100.64.0.0/10 (no RFC 5737 literals; use `[lan-ip]`, `[public-ip]`, `[lan-subnet]`); domains only vendor/doc hosts from the test's list (letsencrypt.org, cloudflare.com, ubuntu.com, nvidia.com, tailscale.com, headscale.net, github.com, example.*, …); no token-like strings or 32+ char blobs.
- **Package match:** every absolute path under `/usr/lib/netting`, `/etc/netting`, `/opt/netting`, `/srv/netting`, `/var/lib/netting` is in the built `.deb`s or is a runtime path the postinst/units create (`core.env`, `secrets/*.key`, `setup-done`, `/srv/netting/{speech,caldav}`, `/opt/netting/speech`). Every systemd unit named is in the package or is `headscale`, `tailscaled`, `fail2ban`, `ddclient`, `mdmonitor`. Put the RAID key file outside these roots (e.g. `/etc/cryptsetup-keys.d/`).
- **Docs:** `docs/setup/netting-host-install.md` = `34ba10e` version plus exactly one added line containing `products/netting/install/GUIDE.md` (a pointer line, e.g. a `>` note under the status line).

## Tests (`install/test/nr4-guide.test.ts`)
Structure and order, per-section content, key rotation, placeholder/IP/domain/token hygiene, units and paths parsed from the guide against `buildDeb` and `buildAgentDeb` data, docs pointer by `git show 34ba10e` and `git diff`.

## Resolved (Planner, Irileth, 2026-12-15)
`hygiene.test.ts` allows the literal `letsencrypt.org` in `install/GUIDE.md` only (ISSUES 59). RFC 5737 IPs stay forbidden in the guide.
