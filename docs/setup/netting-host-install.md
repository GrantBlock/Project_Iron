# Netting host install: the Boxx on Linux (base layer)

2026-12-12 · Irileth (Planner) with Grant. **Status: Draft v1, conflicts with the built installer (flagged 2026-12-14).** `products/netting/SPEC.md` §7.1 and `products/netting/install/GUIDE.md` (Netting Run 1a, NT14) use md RAID 1 + LUKS + ext4 (not ZFS), Headscale's own Let's Encrypt on the LAN address (not Caddy), and the CA built into core (not step-ca); the `netting-host` `.deb` expects that layout. Until Grant decides, follow SPEC §7.1 / GUIDE.md for disks, Headscale, CA and fail2ban; steps 1–9 here (firmware, OS, NVIDIA before TPM, clevis) still apply. This installs the **host base layer** that Netting core will run on later. Netting core, the Netting Agent and the speech service are not built yet. They are installed in the Netting core run (end of this file).
> **Use [`products/netting/install/GUIDE.md`](../../products/netting/install/GUIDE.md) for the install (NR4, the one install guide).**

How to use this file: do the steps in order at the Boxx's keyboard (SSH from step 6 on). Each step ends with a **Check**. Don't go to the next step until the check passes. Commands are run as your admin user with `sudo` unless the step says otherwise.

## Decided for this install (Grant 2026-12-12)

| # | Decision |
| --- | --- |
| G1 | OS: **Ubuntu Server 24.04 LTS** on bare metal |
| G2 | **Linux only**: the Boxx does not dual-boot; Windows is removed |
| G3 | GPU: **RTX A4000 only** at install; the RTX 3090 goes in later (Appendix A) |
| G4 | Disks: **1 × 500 GB OS disk; 2 × 1 TB NVMe mirrored** for data, **1 TB usable** (replaces "about 2 TB" for the start). Grant may later switch to 2 × 1 TB as Shared (2 TB, no mirror) plus a 2 TB external drive (Appendix B) |
| G5 | Encryption: **LUKS + TPM2 auto-unlock**, with a recovery passphrase kept offline |
| G6 | Headscale and DERP are **reachable from outside** at Grant's own subdomain, written here only as `[headscale-url]` (the repo is public) |
| G7 | Backups: **delayed** (unchanged from the plan, N23). This guide sets up no backup job; Appendix C is the later step |

Everything else in this file is `Draft (not yet approved by Grant):` unless marked otherwise. The Draft picks are listed in one table so they can be approved or changed together:

| # | Draft pick (not yet approved by Grant) | Why |
| --- | --- | --- |
| D1 | Packages + systemd, no containers (N4) | Fewer moving parts for one host; matches the SPEC's service list |
| D2 | **ZFS mirror** on top of the two LUKS data disks (pool `netpool`) | Checksums and scrubs catch silent corruption; snapshots later feed version history and backups; the mirror can be turned into a 2 TB stripe without a reinstall (G4, Appendix B) |
| D3 | OS disk: Ubuntu installer's encrypted LVM; TPM2 unlock with **clevis** bound to PCR 7. Data disks: LUKS2 with a keyfile on the encrypted OS disk, opened at boot by `/etc/crypttab` | Ubuntu 24.04 uses initramfs-tools, where clevis is the supported TPM route |
| D4 | Reverse proxy **Caddy** on 443: public site `[headscale-url]` (Let's Encrypt) bound to the LAN address; tailnet site `[netting-host]` (private CA) bound to the host's tailnet address only | One proxy routes by hostname (N5); the core site can't be reached from the internet |
| D5 | Private CA **step-ca** (smallstep) on `127.0.0.1:9000` with an ACME provisioner; Caddy gets `[netting-host]` certificates from it (N7) | A separate CA that core, the Agent installer and Hoard can all use; root valid 10 years, leaf certificates renewed automatically |
| D6 | Headscale's embedded DERP (region 999), STUN on 3478/UDP; Tailscale's public DERP map **turned off** | Grant: own relays, not Tailscale's |
| D7 | Firewall **ufw**: deny in by default; allow 443/TCP and 3478/UDP from anywhere, 41641/UDP (direct WireGuard), SSH from the LAN and the tailnet only | Only what Headscale and DERP need faces the internet |
| D8 | fail2ban jail `netting-443` on Caddy's JSON access log: 5 responses of 401/403 in 10 min → 1 h ban (ufw); plus the stock `sshd` jail | fail2ban on 443 (Grant 2026-12-11) |
| D9 | Radicale from Ubuntu's package, on `127.0.0.1:5232`, proxied at `https://[netting-host]/radicale/`, htpasswd (bcrypt) auth, storage on the mirror | Burst O4 a: CalDAV on the host |
| D10 | Service users `netting`, `netting-agent`, `netting-speech`, `radicale`; folder layout in step 11 | One user per service; nothing runs as root except the proxy's port binding |
| D11 | System clock in **UTC** | Matches the SPEC rule that times are stored in UTC |
| D12 | Unattended security updates **without** automatic reboot | An always-on host shouldn't reboot itself mid-run |

## Placeholders

Fill these in on paper or in a local file that **is not in this repository**.

| Placeholder | What it is |
| --- | --- |
| `[netting-host-short]` | The Boxx's Linux host name, e.g. a single word |
| `[admin-user]` | Your Linux login on the Boxx (also the Headscale user) |
| `[lan-subnet]` | Your home LAN, e.g. `192.168.x.0/24` |
| `[boxx-lan-ip]` | The Boxx's fixed LAN address |
| `[lan-gateway]` | Your router's LAN address |
| `[lan-dns]` | The DNS server the Boxx uses (often the router) |
| `[public-ip]` | Your home's public IPv4 address |
| `[headscale-url]` | The public Headscale host name (your subdomain), used as `https://[headscale-url]` |
| `[tailnet-domain]` | The MagicDNS domain inside the tailnet; must **not** be the same as or under `[headscale-url]`'s domain (Headscale refuses that) |
| `[netting-host]` | The Boxx's tailnet name, `[netting-host-short].[tailnet-domain]` |
| `[host-tailnet-ip]` | The Boxx's tailnet IPv4 (100.64.x.x), shown in step 16 |
| `[admin-email]` | The email Let's Encrypt sends expiry notices to |
| `[os-disk]`, `[data-disk-1]`, `[data-disk-2]` | The disks' `/dev/disk/by-id/...` names (step 3, step 10) |
| `[headscale-version]`, `[driver-version]` | Version numbers you read off at install time |

**Write down offline, never in the repo or a chat:** the OS disk passphrase (recovery), the data disks' recovery passphrase, the step-ca password, the Radicale password.

---

## Part 1: Hardware and OS

### Step 1. Prepare the Boxx's firmware

1. Copy anything you still need off the Windows install. G2 removes it.
2. Update the motherboard BIOS/UEFI to the latest release **now**. A firmware update after step 9 changes the TPM measurements, and the host then asks for the passphrase once.
3. In the BIOS setup:
   - TPM 2.0 **on** (Intel boards: "PTT" or "Intel Platform Trust Technology").
   - Secure Boot **on**, with the standard (Microsoft) keys.
   - Restore on AC power loss: **Power On** (always-on host).
   - Storage in AHCI/NVMe mode, not RAID/RST.
   - Boot order: USB first for the install.
4. With the case open, note which slot holds the 500 GB OS disk and which hold the two 1 TB NVMe drives.

**Check:** the BIOS shows TPM 2.0 enabled, Secure Boot enabled, three drives detected (500 GB and 2 × 1 TB), and the AC-loss setting at Power On.

### Step 2. Make the install USB

On any PC, download the Ubuntu Server 24.04 LTS ISO from ubuntu.com and its `SHA256SUMS`, check the hash, and write it to a USB stick (balenaEtcher, Rufus in DD mode, or `dd`).

**Check:** the hash of the ISO matches the `SHA256SUMS` line for it.

### Step 3. Install Ubuntu Server on the 500 GB disk

Boot the Boxx from the USB stick and run the installer:

1. Language and keyboard: yours. Installer type: **Ubuntu Server** (not minimized).
2. Network: the wired port, DHCP for now (step 5 makes it fixed).
3. Storage: **Custom storage layout** isn't needed. Choose **Use an entire disk**, pick **only the 500 GB disk**, tick **Set up this disk as an LVM group** and **Encrypt the LVM group with LUKS**. Enter the OS passphrase (write it down offline). Leave the two 1 TB disks **untouched**.
4. Profile: your name, server name `[netting-host-short]`, user `[admin-user]`, a strong password.
5. Ubuntu Pro: skip. **Install OpenSSH server: yes.** Import SSH keys: optional.
6. Featured snaps: **none**.
7. Reboot and remove the USB stick when it asks.

**Check:** the Boxx asks for the LUKS passphrase at boot, then reaches a login prompt. Log in and run:

```bash
lsblk -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT
ls -l /dev/disk/by-id/ | grep -v part
```

The 500 GB disk shows a `crypto_LUKS` partition holding the LVM volumes (`/`). The two 1 TB disks show no partitions. Write the three `by-id` names down as `[os-disk]`, `[data-disk-1]`, `[data-disk-2]` (use the `nvme-<model>_<serial>` names, not `nvme-eui.*`).

### Step 4. Update and set the base

```bash
sudo apt update && sudo apt full-upgrade -y
sudo apt install -y curl gnupg ca-certificates jq htop tmux unattended-upgrades \
  zfsutils-linux cryptsetup clevis clevis-luks clevis-tpm2 clevis-initramfs tpm2-tools \
  ufw fail2ban python3-venv python3-pip ffmpeg
sudo timedatectl set-timezone Etc/UTC          # D11
sudo dpkg-reconfigure -plow unattended-upgrades  # answer Yes
# D12: never reboot on its own
echo 'Unattended-Upgrade::Automatic-Reboot "false";' | sudo tee /etc/apt/apt.conf.d/52netting-no-reboot
# Never sleep or suspend
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target
sudo reboot
```

**Check:** after the reboot, `timedatectl` shows `Time zone: Etc/UTC` and `System clock synchronized: yes`. `systemctl status sleep.target` says `masked`. `sudo tpm2_getcap properties-fixed | grep -A1 TPM2_PT_FAMILY_INDICATOR` shows `2.0`.

### Step 5. Fix the LAN address

1. On the router, add a DHCP reservation for the Boxx's wired MAC address at `[boxx-lan-ip]`.
2. On the Boxx, find the interface name (`ip -br link`, e.g. `enp...`) and replace the installer's netplan file:

```bash
sudo tee /etc/netplan/50-cloud-init.yaml >/dev/null <<'EOF'
network:
  version: 2
  ethernets:
    [lan-interface]:
      dhcp4: false
      addresses: [[boxx-lan-ip]/24]
      routes:
        - to: default
          via: [lan-gateway]
      nameservers:
        addresses: [[lan-dns]]
EOF
echo 'network: {config: disabled}' | sudo tee /etc/cloud/cloud.cfg.d/99-disable-network-config.cfg
sudo chmod 600 /etc/netplan/50-cloud-init.yaml
sudo netplan try    # press Enter to keep it if the connection survives
```

**Check:** `ip -br addr` shows `[boxx-lan-ip]/24`. `ping -c3 [lan-gateway]` and `ping -c3 ubuntu.com` both answer. After a reboot the address is still `[boxx-lan-ip]`.

### Step 6. SSH with keys only

From your desk PC: `ssh-copy-id [admin-user]@[boxx-lan-ip]`, then on the Boxx:

```bash
sudo tee /etc/ssh/sshd_config.d/10-netting.conf >/dev/null <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
EOF
sudo systemctl restart ssh
```

From here on you can work over SSH.

**Check:** from your desk PC, `ssh [admin-user]@[boxx-lan-ip]` logs in with no password prompt, and `ssh -o PubkeyAuthentication=no [admin-user]@[boxx-lan-ip]` is refused with `Permission denied (publickey)`.

---

## Part 2: GPU

### Step 7. NVIDIA driver for the RTX A4000

Install the driver **before** step 9. With Secure Boot on, the driver's kernel module is signed with a new key (MOK) that you enrol once. Enrolling it after the TPM binding would trigger a passphrase prompt.

```bash
sudo ubuntu-drivers list --gpgpu        # note the newest "nvidia-driver-[driver-version]-server-open" (or -server)
sudo ubuntu-drivers install --gpgpu nvidia:[driver-version]-server
sudo apt install -y nvidia-utils-[driver-version]-server
sudo reboot
```

If the install asks for a Secure Boot (MOK) password, choose one. At the next boot a blue **MOK management** screen appears: **Enroll MOK → Continue → Yes**, then enter that password. You need a keyboard on the Boxx for this.

**Check:** `nvidia-smi` lists **NVIDIA RTX A4000, 16376 MiB** (about 16 GB) with a driver and CUDA version in the header. `mokutil --sb-state` says `SecureBoot enabled`.

### Step 8. CUDA check for Parakeet

Parakeet runs under PyTorch/NeMo, whose wheels bring their own CUDA runtime. The host needs only the driver (A); no separate CUDA toolkit is installed. Netting core's task V1 installs the real speech service. This step only proves the GPU works from Python.

```bash
python3 -m venv ~/cuda-check
~/cuda-check/bin/pip install --upgrade pip
~/cuda-check/bin/pip install torch --index-url https://download.pytorch.org/whl/cu124
~/cuda-check/bin/python - <<'EOF'
import torch
print("cuda:", torch.cuda.is_available(), torch.version.cuda)
print("gpu:", torch.cuda.get_device_name(0))
x = torch.randn(4096, 4096, device="cuda"); print("matmul ok:", float((x @ x).sum()) != 0)
EOF
rm -rf ~/cuda-check
```

(If `ubuntu-drivers` picked a driver older than the wheel's CUDA build, use the matching `cu1xx` index from pytorch.org instead.)

**Check:** the script prints `cuda: True`, `gpu: NVIDIA RTX A4000` and `matmul ok: True`.

Optional (A): a real Parakeet test belongs to V1 and downloads the `nvidia/parakeet-tdt-0.6b-v3` weights (about 2.5 GB). Skip it here unless you want to see speech work now.

---

## Part 3: Disks and encryption

### Step 9. OS disk unlocks with the TPM

```bash
sudo blkid -t TYPE=crypto_LUKS           # the OS disk's LUKS partition, e.g. /dev/nvme0n1p3
sudo clevis luks bind -d [os-luks-partition] tpm2 '{"pcr_ids":"7"}'   # asks for the OS passphrase
sudo update-initramfs -u -k all
sudo reboot
```

The passphrase from step 3 stays on the disk as the recovery key. Keep it offline. You need it after a BIOS update, a Secure Boot change or a TPM reset.

**Check:** the Boxx boots to the login prompt with **no passphrase entered**. `sudo clevis luks list -d [os-luks-partition]` shows `1: tpm2 '{"hash":"sha256","key":"ecc","pcr_bank":"sha256","pcr_ids":"7"}'`. `sudo cryptsetup luksDump [os-luks-partition] | grep -c 'luks2'` is non-zero.

### Step 10. Data mirror: LUKS on both 1 TB disks, ZFS on top (D2, D3)

This **erases** both 1 TB disks.

```bash
# 1. Keyfile on the encrypted OS disk
sudo install -d -m 0700 /etc/luks-keys
sudo dd if=/dev/urandom of=/etc/luks-keys/netdata.key bs=512 count=8
sudo chmod 0400 /etc/luks-keys/netdata.key

# 2. Encrypt each disk with the keyfile, then add the recovery passphrase
for d in [data-disk-1] [data-disk-2]; do
  sudo cryptsetup luksFormat --type luks2 --batch-mode /dev/disk/by-id/$d /etc/luks-keys/netdata.key
  sudo cryptsetup luksAddKey --key-file /etc/luks-keys/netdata.key /dev/disk/by-id/$d   # type the data recovery passphrase
done

# 3. Open them at every boot
sudo tee -a /etc/crypttab >/dev/null <<'EOF'
netdata0 /dev/disk/by-id/[data-disk-1] /etc/luks-keys/netdata.key luks,discard
netdata1 /dev/disk/by-id/[data-disk-2] /etc/luks-keys/netdata.key luks,discard
EOF
sudo systemctl daemon-reload
sudo systemctl start systemd-cryptsetup@netdata0 systemd-cryptsetup@netdata1

# 4. The mirrored pool
sudo zpool create -o ashift=12 -o cachefile=/etc/zfs/zpool.cache \
  -O compression=lz4 -O atime=off -O xattr=sa -O acltype=posixacl -O mountpoint=none \
  netpool mirror /dev/mapper/netdata0 /dev/mapper/netdata1
```

**Check:**
- `sudo zpool status netpool` shows `state: ONLINE` and a `mirror-0` with `netdata0` and `netdata1`, both `ONLINE`, `errors: No known data errors`.
- `zpool list netpool` shows about **928G** size (1 TB usable, G4).
- `systemctl cat zfs-import-cache.service | grep -i cryptsetup` shows `After=cryptsetup.target` (the pool waits for the disks to unlock).
- Reboot. With no keyboard input, `sudo zpool status netpool` is `ONLINE` again.

### Step 11. Service users and folders (D10)

```bash
# Users (no login shell, no password)
sudo useradd --system --home-dir /var/lib/netting        --shell /usr/sbin/nologin --user-group netting
sudo useradd --system --home-dir /var/lib/netting-agent  --shell /usr/sbin/nologin --user-group netting-agent
sudo useradd --system --home-dir /var/lib/netting-speech --shell /usr/sbin/nologin --user-group netting-speech
sudo usermod -aG video,render netting-speech             # GPU access for Parakeet
# radicale: created by its package in step 20

# Datasets on the mirror
sudo zfs create -o mountpoint=/srv/netting           netpool/netting
sudo zfs create                                       netpool/netting/shared     # Jolt Shared root
sudo zfs create                                       netpool/netting/core       # core DB, sessions, pins, versions, trash
sudo zfs create                                       netpool/netting/radicale   # CalDAV storage
sudo zfs set quota=900G netpool/netting               # keep ZFS out of the last few percent

# Ownership and layout
sudo chown netting:netting /srv/netting/shared /srv/netting/core
sudo chmod 0750 /srv/netting/shared /srv/netting/core
sudo install -d -o netting        -g netting        -m 0750 /srv/netting/core/{db,sessions,pins,versions,trash,uploads}
sudo install -d -o root           -g netting        -m 0750 /etc/netting /etc/netting/core
sudo install -d -o root           -g netting-agent  -m 0750 /etc/netting/agent
sudo install -d -o root           -g netting-speech -m 0750 /etc/netting/speech
sudo install -d -o root           -g root           -m 0700 /etc/netting/credentials   # N15, see "Remaining"
sudo install -d -o netting        -g netting        -m 0750 /var/lib/netting
sudo install -d -o netting-agent  -g netting-agent  -m 0750 /var/lib/netting-agent
sudo install -d -o netting-speech -g netting-speech -m 0750 /var/lib/netting-speech /var/lib/netting-speech/models
sudo install -d -o root           -g root           -m 0755 /opt/netting /opt/netting/{core,agent,speech}
```

Layout this creates (Draft):

| Path | Disk | Owner | For |
| --- | --- | --- | --- |
| `/srv/netting/shared/` | mirror | `netting` | Jolt Shared root (Shared files, Distill libraries) |
| `/srv/netting/core/{db,sessions,pins,versions,trash,uploads}` | mirror | `netting` | Netting core data (N3 decides the DB) |
| `/srv/netting/radicale/` | mirror | `radicale` | CalDAV collections (step 20) |
| `/opt/netting/{core,agent,speech}/` | OS | root | Program files (empty until the core run) |
| `/etc/netting/{core,agent,speech}/` | OS | root:service | Config files |
| `/etc/netting/credentials/` | OS | root, 0700 | Host secrets until N15 picks a store |
| `/var/lib/netting*/` | OS | each service | State, caches |
| `/var/lib/netting-speech/models/` | OS | `netting-speech` | Parakeet (and later TTS) weights, downloaded at install, never in the repo |

**Check:** `zfs list -r netpool` lists `netpool/netting`, `/shared`, `/core`, `/radicale` with their mountpoints under `/srv/netting`. `id netting-speech` shows the groups `video` and `render`. `sudo -u netting touch /srv/netting/shared/.probe && sudo -u netting rm /srv/netting/shared/.probe` works. `sudo -u netting-agent ls /srv/netting/core` is **denied**.

---

## Part 4: Network and exposure

### Step 12. Firewall (D7)

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from [lan-subnet] to any port 22 proto tcp comment 'SSH from LAN'
sudo ufw allow in on tailscale0 to any port 22 proto tcp comment 'SSH from tailnet'
sudo ufw allow 443/tcp   comment 'Caddy: Headscale + DERP (public), Netting (tailnet)'
sudo ufw allow 3478/udp  comment 'DERP STUN'
sudo ufw allow 41641/udp comment 'Tailscale direct WireGuard'
sudo ufw enable
```

Port 80 stays closed. Caddy gets its Let's Encrypt certificate over 443 (TLS-ALPN challenge).

**Check:** `sudo ufw status verbose` shows `Default: deny (incoming)` and exactly the five rules above. Your SSH session is still connected.

### Step 13. Router, DNS and public reachability (N5, G6)

1. **CGNAT check:** compare the router's WAN address with `curl -4 https://ifconfig.me` from the Boxx. If they differ (or the WAN address is in `100.64.0.0/10`), your ISP uses CGNAT, port forwards won't work, and this step stops here. Tell Irileth: the fix is a public relay box, which is a separate decision.
2. **Port forwards** on the router to `[boxx-lan-ip]`: **443/TCP** and **3478/UDP**. Nothing else.
3. **DNS:** at your domain's DNS provider, create an **A record** for `[headscale-url]` → `[public-ip]`, TTL 300. If your home IP changes, also set up dynamic DNS for that record (Draft: decided separately).
4. **At home (hairpin):** on the Boxx, add `[boxx-lan-ip] [headscale-url]` to `/etc/hosts`. If the router doesn't support NAT loopback, add the same override in the router's local DNS so home PCs reach Headscale over the LAN.

**Check:** `dig +short [headscale-url] @1.1.1.1` returns `[public-ip]`. `getent hosts [headscale-url]` on the Boxx returns `[boxx-lan-ip]`. (Port checks come in step 15, once something listens.)

### Step 14. Headscale with its embedded DERP (D6)

```bash
cd /tmp
curl -fLO https://github.com/juanfont/headscale/releases/download/v[headscale-version]/headscale_[headscale-version]_linux_amd64.deb
sudo apt install -y ./headscale_[headscale-version]_linux_amd64.deb
```

Edit `/etc/headscale/config.yaml`, starting from the file the package installed (it matches its version), and set these keys. Leave the rest as shipped.

```yaml
server_url: https://[headscale-url]
listen_addr: 127.0.0.1:8080          # only Caddy reaches it
metrics_listen_addr: 127.0.0.1:9090
grpc_listen_addr: 127.0.0.1:50443
prefixes:
  v4: 100.64.0.0/10
  v6: fd7a:115c:a1e0::/48
derp:
  server:
    enabled: true
    region_id: 999
    region_code: "netting"
    region_name: "Netting host"
    stun_listen_addr: "0.0.0.0:3478"
    automatically_add_embedded_derp_region: true
    ipv4: [public-ip]
  urls: []                           # no Tailscale public relays (Grant)
  paths: []
  auto_update_enabled: false
dns:
  magic_dns: true
  base_domain: [tailnet-domain]
  nameservers:
    global:
      - [lan-dns]
policy:
  mode: file
  path: /etc/headscale/acl.hujson
```

Draft ACL (N24) in `/etc/headscale/acl.hujson`. Per-session VNC limits come later in Netting core.

```jsonc
{
  "tagOwners": {
    "tag:host":  ["[admin-user]@"],
    "tag:pc":    ["[admin-user]@"],
    "tag:phone": ["[admin-user]@"]
  },
  "acls": [
    // PCs reach the host's HTTPS and SSH, and each other (Shatter, VNC on request)
    { "action": "accept", "src": ["tag:pc"],    "dst": ["tag:host:443", "tag:host:22", "tag:pc:*"] },
    // Phones reach the host's HTTPS only (Hoard)
    { "action": "accept", "src": ["tag:phone"], "dst": ["tag:host:443"] },
    // The host reaches PCs (Agent, ai-workload, VNC bridge)
    { "action": "accept", "src": ["tag:host"],  "dst": ["tag:pc:*"] }
  ]
}
```

(Older Headscale releases write users as `"[admin-user]"` without the `@`. Use the spelling the release notes for `[headscale-version]` give.)

```bash
sudo systemctl enable --now headscale
sudo headscale users create [admin-user]
```

**Check:** `systemctl is-active headscale` is `active`. `curl -s http://127.0.0.1:8080/health` returns `{"status":"pass"}` (or the release's healthy body). `sudo headscale users list` shows `[admin-user]`. `sudo ss -ulpn | grep 3478` shows headscale on `0.0.0.0:3478`. `sudo journalctl -u headscale -n 50` has no `policy` errors.

### Step 15. Caddy for the public Headscale site (D4)

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
sudo install -d -o caddy -g caddy -m 0750 /var/log/caddy
```

`/etc/caddy/Caddyfile` (public part only; step 18 adds the tailnet site):

```caddy
{
	email [admin-email]
}

[headscale-url] {
	bind [boxx-lan-ip]
	reverse_proxy 127.0.0.1:8080
	log {
		output file /var/log/caddy/access.log
		format json
	}
}
```

```bash
sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

**Check:**
- `sudo journalctl -u caddy -n 50 | grep -i 'certificate obtained'` shows a Let's Encrypt certificate for `[headscale-url]`.
- From your phone **on cellular (Wi-Fi off)**, open `https://[headscale-url]/health`: it loads with a valid padlock.
- From the phone on cellular, `https://[headscale-url]/derp/probe` answers (a blank or short page, no TLS error).

### Step 16. Join the Boxx to its own tailnet

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo headscale preauthkeys create --user [admin-user] --expiration 1h --tags tag:host
# (older releases: no --tags; then tag the node afterwards with: headscale nodes tag -i <id> -t tag:host)
sudo tailscale up --login-server https://[headscale-url] --authkey [preauth-key-from-above] \
  --hostname [netting-host-short] --accept-dns=true
```

Don't paste the pre-auth key anywhere else. It is single use and expires in 1 hour.

**Check:** `sudo headscale nodes list` shows `[netting-host-short]`, online, tag `tag:host`. `tailscale ip -4` prints a `100.64.x.x` address: write it down as `[host-tailnet-ip]`. `tailscale status` lists the Boxx. `getent hosts [netting-host]` returns `[host-tailnet-ip]`. `tailscale netcheck` lists only region **999 / Netting host** under DERP latency.

Make Caddy wait for the tailnet address, because step 18 binds to it:

```bash
sudo mkdir -p /etc/systemd/system/caddy.service.d
sudo tee /etc/systemd/system/caddy.service.d/10-after-tailscale.conf >/dev/null <<'EOF'
[Unit]
After=tailscaled.service network-online.target
Wants=tailscaled.service network-online.target
[Service]
ExecStartPre=/bin/sh -c 'for i in $(seq 1 30); do tailscale ip -4 >/dev/null 2>&1 && exit 0; sleep 1; done; exit 1'
EOF
sudo systemctl daemon-reload
```

**Check:** `systemctl cat caddy | grep -A2 '10-after-tailscale'` shows the drop-in.

### Step 17. Private CA (D5)

```bash
cd /tmp
# Download the current step-cli and step-ca .deb packages from smallstep's GitHub releases, then:
sudo apt install -y ./step-cli_*_amd64.deb ./step-ca_*_amd64.deb
sudo useradd --system --home-dir /etc/step-ca --shell /usr/sbin/nologin --user-group step
sudo install -d -o step -g step -m 0700 /etc/step-ca
sudo -u step env STEPPATH=/etc/step-ca step ca init \
  --deployment-type standalone --name "Netting CA" \
  --dns 127.0.0.1 --dns localhost --address 127.0.0.1:9000 \
  --provisioner [admin-user] --acme
# It asks for a password: write it down offline, then store it for the service:
sudo -u step sh -c 'umask 077; cat > /etc/step-ca/password.txt'   # type it, then Ctrl-D
```

Run it as a service (`/etc/systemd/system/step-ca.service`):

```ini
[Unit]
Description=Netting private CA (step-ca)
After=network-online.target
Wants=network-online.target

[Service]
User=step
Group=step
Environment=STEPPATH=/etc/step-ca
ExecStart=/usr/bin/step-ca /etc/step-ca/config/ca.json --password-file /etc/step-ca/password.txt
Restart=on-failure
NoNewPrivileges=yes
ProtectSystem=full
ProtectHome=yes
ReadWritePaths=/etc/step-ca/db

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now step-ca
sudo install -m 0644 /etc/step-ca/certs/root_ca.crt /etc/caddy/netting-root.crt
sudo install -m 0644 /etc/step-ca/certs/root_ca.crt /usr/local/share/ca-certificates/netting-root.crt
sudo update-ca-certificates
```

`root_ca.crt` is the file phones, iPads and PCs install and trust (Hoard S0, Agent installer). It is public and safe to copy. The **keys** in `/etc/step-ca/secrets/` never leave the host.

**Check:** `systemctl is-active step-ca` is `active`. `curl -s --cacert /etc/caddy/netting-root.crt https://127.0.0.1:9000/health` returns `{"status":"ok"}`. `sudo -u step env STEPPATH=/etc/step-ca step ca provisioner list | jq -r '.[].type'` includes `ACME`. `step certificate inspect /etc/caddy/netting-root.crt --short` shows about 10 years of validity.

### Step 18. HTTPS for `[netting-host]` on the tailnet only

Add this site to `/etc/caddy/Caddyfile` below the Headscale site:

```caddy
[netting-host] {
	bind [host-tailnet-ip]
	tls {
		ca https://127.0.0.1:9000/acme/acme/directory
		ca_root /etc/caddy/netting-root.crt
	}

	@outside not remote_ip 100.64.0.0/10 fd7a:115c:a1e0::/48
	respond @outside 403

	# Radicale (step 20)
	handle_path /radicale/* {
		reverse_proxy 127.0.0.1:5232 {
			header_up X-Script-Name /radicale
		}
	}

	# Netting core goes here in the core run (127.0.0.1:[core-port])
	handle {
		respond "Netting core is not installed yet" 503
	}

	log {
		output file /var/log/caddy/access.log
		format json
	}
}
```

```bash
sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl restart caddy
```

Then join one desk PC so you can test from it: install the Tailscale client on `[pc-1]`, sign in with `tailscale login --login-server https://[headscale-url]` and approve it on the Boxx with `sudo headscale nodes register --user [admin-user] --key <key shown on the PC>`, then `sudo headscale nodes tag -i <id> -t tag:pc`. On `[pc-1]`, install `netting-root.crt` as a trusted root (Windows: `certlm.msc` → Trusted Root Certification Authorities → Import).

**Check:**
- On the Boxx: `curl -s -o /dev/null -w '%{http_code}\n' https://[netting-host]/` prints `503`, with no TLS error.
- On `[pc-1]`: `https://[netting-host]/` in the browser shows "Netting core is not installed yet" with a valid padlock (issuer "Netting CA").
- From a laptop on cellular **without** the tailnet: `curl -v --resolve [netting-host]:443:[public-ip] https://[netting-host]/` fails at the TLS handshake (the public listener has no `[netting-host]` site; it is bound only to the tailnet address).
- `sudo ss -tlpn | grep ':443'` shows Caddy on `[boxx-lan-ip]:443` and `[host-tailnet-ip]:443` and **not** on `0.0.0.0:443`.

### Step 19. fail2ban on 443 (D8)

`/etc/fail2ban/filter.d/netting-443.conf`:

```ini
[Definition]
# Caddy JSON access log: one line per request
failregex = ^.*"remote_ip":"<HOST>".*"status":(401|403)\b.*$
ignoreregex =
datepattern = "ts":{EPOCH}
```

`/etc/fail2ban/jail.d/netting.local`:

```ini
[DEFAULT]
banaction = ufw
ignoreip = 127.0.0.1/8 ::1

[netting-443]
enabled  = true
port     = 443
protocol = tcp
filter   = netting-443
logpath  = /var/log/caddy/access.log
backend  = auto
maxretry = 5
findtime = 10m
bantime  = 1h

[sshd]
enabled = true
```

Make Caddy's log readable by fail2ban and rotated:

```bash
sudo tee /etc/logrotate.d/caddy-netting >/dev/null <<'EOF'
/var/log/caddy/access.log {
  daily
  rotate 14
  compress
  missingok
  notifempty
  copytruncate
}
EOF
sudo systemctl restart fail2ban
```

**Check:**
- `sudo fail2ban-client status` lists `netting-443` and `sshd`.
- Synthetic line test (invented TEST-NET address):
  ```bash
  echo '{"level":"info","ts":1765584000.0,"logger":"http.log.access","msg":"handled request","request":{"remote_ip":"203.0.113.9","method":"GET","host":"example.invalid","uri":"/"},"status":401}' > /tmp/f2b.log
  sudo fail2ban-regex /tmp/f2b.log /etc/fail2ban/filter.d/netting-443.conf
  ```
  shows `Failregex: 1 total` and `Lines: 1 lines, 0 ignored, 1 matched`.
- Ban and unban: `sudo fail2ban-client set netting-443 banip 203.0.113.9`, then `sudo ufw status | grep 203.0.113.9` shows a deny rule. `sudo fail2ban-client set netting-443 unbanip 203.0.113.9` removes it.

### Step 20. Radicale (CalDAV for Burst, D9)

```bash
sudo apt install -y radicale apache2-utils
sudo chown radicale:radicale /srv/netting/radicale && sudo chmod 0750 /srv/netting/radicale
sudo htpasswd -B -c /etc/radicale/users [admin-user]     # Radicale password: write it down offline
sudo chown root:radicale /etc/radicale/users && sudo chmod 0640 /etc/radicale/users
```

`/etc/radicale/config`:

```ini
[server]
hosts = 127.0.0.1:5232

[auth]
type = htpasswd
htpasswd_filename = /etc/radicale/users
htpasswd_encryption = bcrypt

[rights]
type = owner_only

[storage]
filesystem_folder = /srv/netting/radicale/collections
```

```bash
systemctl cat radicale >/dev/null 2>&1 && echo "packaged unit present"
sudo systemctl enable --now radicale
```

If no packaged unit is present, tell Irileth; the core run then ships `netting-radicale.service`.

**Check:** `systemctl is-active radicale` is `active`. `sudo ss -tlpn | grep 5232` shows `127.0.0.1:5232` only. From `[pc-1]`: `curl -s -o /dev/null -w '%{http_code}\n' https://[netting-host]/radicale/` prints `401`, and `curl -u [admin-user] -s -o /dev/null -w '%{http_code}\n' https://[netting-host]/radicale/` prints `200` (or `302`).

---

## Part 5: Final check

### Step 21. Cold reboot test

Pull the power cord for 10 seconds, plug it back in, and touch nothing.

**Check** (over SSH from `[pc-1]` once the Boxx is up, within about 3 minutes):

```bash
systemctl is-active headscale caddy step-ca radicale fail2ban tailscaled ufw
sudo zpool status -x                     # "all pools are healthy"
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader
tailscale ip -4                          # [host-tailnet-ip], unchanged
sudo fail2ban-client status netting-443
curl -s -o /dev/null -w '%{http_code}\n' https://[netting-host]/   # 503
```

Every service says `active`; the pool is healthy; the A4000 is listed; the phone on cellular still loads `https://[headscale-url]/health`. The Boxx powered on by itself (step 1) and unlocked by itself (steps 9–10).

### Step 22. Record what you set

Record the approved choices in `docs/agentic-dev-plan.md` (Irileth does this when you say which Drafts are approved). Keep offline: the OS recovery passphrase, the data recovery passphrase, the step-ca password and the Radicale password. **Don't** commit `[headscale-url]`, `[public-ip]`, `[tailnet-domain]`, keys, or `headscale nodes list` output.

---

## Appendix A. Adding the RTX 3090 later (G3)

1. Power off; fit the 3090 in the second slot with its own PCIe power leads. Check the PSU rating first (A4000 140 W + 3090 350 W plus the rest of the Boxx).
2. Boot. The TPM unlock still works: PCR 7 doesn't change for a new card. If it asks for the passphrase, use the recovery passphrase, then rebind: `sudo clevis luks unbind -d [os-luks-partition] -s <slot from clevis luks list>` and rerun step 9's `clevis luks bind`.
3. **Check:** `nvidia-smi` lists both cards. Pin services per card with `CUDA_VISIBLE_DEVICES` (speech on the A4000, the local language model on the 3090: Draft, decided in the core run with N10/N12).

## Appendix B. Switching to 2 TB Shared + a 2 TB external drive (G4, Grant asked)

Yes, this works without a reinstall, because the pool is ZFS (D2):

1. Connect the 2 TB external drive; encrypt it with LUKS (as step 10) and use it as the **backup target** first (Appendix C). Make sure a full backup has completed.
2. `sudo zpool detach netpool netdata1`: the pool keeps running on `netdata0` alone.
3. `sudo zpool add netpool /dev/mapper/netdata1`: the pool becomes a 2-disk stripe, about 2 TB.
4. Raise the quota: `sudo zfs set quota=1.8T netpool/netting`.

Trade-off: after step 3 **one failed NVMe loses the whole pool**, so the external backup is the only copy. Decide this when you do it.

**Check:** `zpool status netpool` shows two top-level disks, no `mirror-0`; `zpool list` shows about 1.8T.

## Appendix C. Backups (delayed, G7)

No backup job is installed by this guide. When Grant brings backups in (N23), the Draft plan is: restic, encrypted, nightly by a systemd timer, from ZFS snapshots of `netpool/netting` and `/etc` (minus `/etc/luks-keys`), to the LUKS-encrypted external drive (Appendix B step 1) or another PC on the tailnet; Burst shows the timer as a `netting-job`. Until then, the mirror protects against one disk failure only, not against deletion, ransomware or a lost host.

---

## What remains for the Netting core run

This guide stops at the base layer. The Netting core run (`products/netting/HANDOFF.md`, queue item 6) still has to:

1. **Answer the open decisions** that the base layer left as placeholders: N3 (runtime and DB), N13 (users), N15 (host secret store, replacing `/etc/netting/credentials/`), N17 (`[core-port]`, `[agent-port]`), N24 (final ACL), plus C1–C4 (base path, who calls core, auth, HTTPS on the app hosts 3500/3600/3700).
2. **Install Netting core** into `/opt/netting/core`, data in `/srv/netting/core`, as `netting-core.service` (user `netting`, bound to `127.0.0.1:[core-port]`), and replace the 503 `handle` block in the Caddyfile with `reverse_proxy 127.0.0.1:[core-port]`.
3. **Install the speech service** (`netting-speech.service`, user `netting-speech`, VOICE V1): Parakeet weights into `/var/lib/netting-speech/models`, `/speech/status`; TTS only if N11 says so.
4. **Headscale integration:** create a Headscale API key for core (stored per N15), device registry from the node list, pre-auth keys for Add device (D4), node expiry on revoke.
5. **CA integration:** core (or the D5 first-run screen) hands out `root_ca.crt` to phones (Hoard S0) and the Agent installer; decide certificate lifetimes (N7).
6. **Mobile ports proxy:** a wildcard name and certificate for `*.ports.[netting-host]` (Hoard). Headscale's MagicDNS has no wildcard record today (A), so this needs a DNS decision first.
7. **websockify / noVNC** bridge, started by core per session (§2.9).
8. **Netting Agent** on each PC (Windows first), and decide whether the host runs an Agent too (the `netting-agent` user and folders here are ready for it, (A)).
9. **Radicale wiring for Burst:** Burst's CalDAV client credentials (read-only in Run 1, O4 a), and a `netting-radicale.service` if the package didn't ship a unit.
10. **fail2ban:** check that core's 401/403 responses land in Caddy's access log (they do through the proxy), and add a jail for Headscale auth failures if needed.
11. **First-run screen D5** and the hub's Services tab (green/amber/red for headscale, DERP, caddy, step-ca, speech, radicale, fail2ban, `zpool status`).
12. **Backups** (Appendix C) when Grant brings them in, and the version-history/trash retention that uses ZFS snapshots (N22).
13. **Peer relays** once a second-location device exists (N25).
