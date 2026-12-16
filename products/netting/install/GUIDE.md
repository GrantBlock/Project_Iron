# Netting install guide

SPDX-License-Identifier: AGPL-3.0-only

The one install guide for the Netting host (the Boxx) and its devices. Source: `SPEC.md` §7.0–7.4 and `RUN2.md` "Host facts". Do the steps in order. Each step ends with a **Check**: do not go on until it passes. Commands run as your admin user with `sudo`.

Placeholders stay in brackets. Write the real values on paper or on the host, never in the repo or a chat:
- `[headscale-url]`: the public name, a subdomain of your own domain (DNS on Cloudflare).
- `[public-ip]`: the router's public WAN IPv4 address.
- `[lan-ip]`: the host's fixed LAN address. `[lan-subnet]`: your LAN range.
- `[tailnet-domain]`: the tailnet's private name, picked in Step 8.
- `[netting-host]`, `[pc-1]`: the host's and a PC's tailnet names.

Angle brackets (`<version>`, `<key>`) are values you read off the screen on the day. Check each tool's version and menu names on the day (A).

## Step 1. Firmware (BIOS/UEFI)
1. Update the firmware first, from the vendor's support page. An update can reset settings, so set them after it.
2. Enter the firmware setup (F2 or Del at power on).
3. TPM 2.0: **On**. On Intel boards it is often called PTT (Platform Trust Technology).
4. Secure Boot: **On**, with the standard keys.
5. Restore on AC power loss: **Power On**, so the host comes back by itself after a power cut.
6. Boot order: USB first for the install; the Ubuntu disk first after it.

- **Check**: the firmware's main page shows the new version, TPM (PTT) enabled and Secure Boot enabled. With the host on, pull the power cord for 10 s and plug it back in: the host starts by itself.

## Step 2. Ubuntu Server 24.04
The disk layout (`SPEC.md` §7.1):

| Disk | Layout |
| --- | --- |
| 500 GB system disk (Samsung 980 PRO) | EFI (1 GB), `/boot` (2 GB), the rest **LUKS** with `/` on ext4 |
| Two 1 TB NVMe (Samsung 980 PRO) | md RAID 1, then LUKS, then ext4, mounted at `/srv/netting` (about 0.9 TB). Built in Step 5 |

The data mirror unlocks at boot with a key file kept on the system disk (inside the encrypted `/`).

1. Check that nothing on the three disks is still needed. Windows is removed; all three are erased.
2. Boot the Ubuntu Server 24.04 LTS USB stick. Choose **Ubuntu Server** (not minimized).
3. Storage: **Use an entire disk**, pick the **500 GB** disk only, tick **Set up this disk as an LVM group** and **Encrypt the LVM group with LUKS** (A). Do not use the TPM-backed encryption option. Type a long passphrase and write it on paper. Keep it offline: not in the repo, not on the host.
4. On the summary screen, grow `ubuntu-lv` (mounted at `/`) to the full free size. Leave the two 1 TB NVMe disks untouched.
5. Tick **Install OpenSSH server**. Add no snaps.
6. After the first boot: `sudo apt update && sudo apt full-upgrade -y`, then `sudo reboot`.

- **Check**: `lsb_release -d` shows Ubuntu 24.04. `lsblk -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINTS` shows the 500 GB disk with a 1G vfat `/boot/efi`, a 2G ext4 `/boot` and a `crypt` device with an `lvm` volume (`ubuntu-lv`) inside it holding `/`; the two 1 TB NVMe disks have no mount points.

## Step 3. NVIDIA driver
Do this **before** the clevis bind in Step 4. The driver can add a Secure Boot key (MOK), which changes what the TPM measures. Binding first would break the automatic unlock.

1. `sudo ubuntu-drivers install`
2. If it asks for a password, it is enrolling a MOK (Machine Owner Key) for Secure Boot. Pick a short password for this one use.
3. `sudo reboot`. If a blue **MOK management** screen appears: **Enroll MOK**, **Continue**, **Yes**, type that password, **Reboot**.
4. The RTX A4000 goes in now. The RTX 3090 comes later: the same driver covers it. After fitting it, check `nvidia-smi` again; the host may ask for the disk passphrase once, then re-bind as in Step 4.

- **Check**: `nvidia-smi` shows the RTX A4000 and a driver version. `mokutil --sb-state` shows `SecureBoot enabled`.

## Step 4. Clevis TPM2 unlock for the system disk
The system disk then unlocks from the TPM at boot. The passphrase stays as a second key slot for recovery (firmware change, TPM reset, moved disk). Keep the passphrase offline.

1. `sudo apt install clevis clevis-tpm2 clevis-luks clevis-initramfs`
2. Find the LUKS partition on the 500 GB disk: `lsblk -o NAME,SIZE,FSTYPE` (the one with `crypto_LUKS`, for example `nvme0n1p3`). Below it is `<luks-part>`.
3. Bind it to the TPM (Secure Boot state, PCR 7):
   `sudo clevis luks bind -d /dev/<luks-part> tpm2 '{"pcr_ids":"7"}'`
   It asks for the existing passphrase.
4. Rebuild the initramfs: `sudo update-initramfs -u -k all`
5. `sudo reboot`.
6. After a firmware update or a Secure Boot change, the host asks for the passphrase once. Type it, then read the clevis slot number with `sudo clevis luks list -d /dev/<luks-part>` (the number before `: tpm2`, `<slot>`) and run `sudo clevis luks regen -d /dev/<luks-part> -s <slot>`.

- **Check**: `sudo clevis luks list -d /dev/<luks-part>` shows a `tpm2` binding. The reboot reaches the login prompt without asking for the passphrase.

## Step 5. RAID key file and the data mirror
The two 1 TB NVMe disks become one md RAID 1, encrypted with LUKS, ext4 at `/srv/netting`. A key file on the system disk unlocks it at boot, through `/etc/crypttab`.

1. Find the two 1 TB disks with `lsblk -o NAME,SIZE,MODEL`. Below they are `nvme1n1` and `nvme2n1`; use the names you see. The next commands erase them.
2. Build the mirror:
   ```
   sudo apt install mdadm
   sudo wipefs -a /dev/nvme1n1 /dev/nvme2n1
   sudo parted -s /dev/nvme1n1 mklabel gpt mkpart data 1MiB 100% set 1 raid on
   sudo parted -s /dev/nvme2n1 mklabel gpt mkpart data 1MiB 100% set 1 raid on
   sudo mdadm --create /dev/md0 --level=1 --raid-devices=2 /dev/nvme1n1p1 /dev/nvme2n1p1
   sudo mdadm --detail --scan | sudo tee -a /etc/mdadm/mdadm.conf
   ```
3. Make the key file on the system disk (root only):
   ```
   sudo install -d -m 0700 /etc/cryptsetup-keys.d
   sudo dd if=/dev/urandom of=/etc/cryptsetup-keys.d/netting-data.key bs=64 count=1
   sudo chmod 0400 /etc/cryptsetup-keys.d/netting-data.key
   ```
4. Encrypt the mirror with the key file, then add a recovery passphrase (keep it offline, like the system one):
   ```
   sudo cryptsetup luksFormat --type luks2 /dev/md0 /etc/cryptsetup-keys.d/netting-data.key
   sudo cryptsetup luksAddKey --key-file /etc/cryptsetup-keys.d/netting-data.key /dev/md0
   sudo cryptsetup open --key-file /etc/cryptsetup-keys.d/netting-data.key /dev/md0 netting-data
   sudo mkfs.ext4 -L netting-data /dev/mapper/netting-data
   ```
5. Unlock and mount it at boot:
   ```
   echo "netting-data UUID=$(sudo cryptsetup luksUUID /dev/md0) /etc/cryptsetup-keys.d/netting-data.key luks" | sudo tee -a /etc/crypttab
   echo "/dev/mapper/netting-data /srv/netting ext4 defaults 0 2" | sudo tee -a /etc/fstab
   sudo mkdir -p /srv/netting
   sudo update-initramfs -u
   sudo mount /srv/netting
   ```
6. The first sync takes a while. It can run while you go on.

- **Check**: `cat /proc/mdstat` shows `md0 : active raid1` with `[2/2] [UU]` (both drives in sync; during the first sync it also shows a resync line). `df -h /srv/netting` shows about 0.9 TB. After `sudo reboot`, `findmnt /srv/netting` shows `/dev/mapper/netting-data` without any prompt. `lsinitramfs /boot/initrd.img-$(uname -r) | grep -q netting-data.key && echo FOUND || echo absent` prints `absent`: `/boot` is not encrypted, so the key file must never be in the initramfs. If it prints `FOUND`, stop and tell the Planner.

## Step 6. Router: reservation, forwards, UPnP off
For the first host check, use the Google Nest Wifi Pro in the Google Home app (A). The OPNsense box (`SPEC.md` §7.0, option B, chosen) replaces it later: redo the same four settings there.

1. **DHCP reservation**: reserve `[lan-ip]` for the host's wired port. In the Home app: Wi-Fi, Network settings, Advanced networking, DHCP IP reservations (A).
2. **Port forwards** to `[lan-ip]`, nothing else: **443/TCP** (Headscale control and DERP) and **3478/UDP** (STUN). In the Home app: Port management (A).
3. **UPnP off**. In the Home app: Advanced networking, UPnP (A). It is on by default.
4. **CGNAT check**: read the router's WAN address in the app (A). On a LAN device, open a "what is my IP" page; that is `[public-ip]`. They must be the same, and not in `100.64.0.0/10` (CGNAT) or a private range (10.x, 172.16–31.x, 192.168.x). If not, the forwards cannot work: ask the ISP for a public IPv4.
5. Reboot the host once so it takes `[lan-ip]`.

- **Check**: `ip -4 addr` on the host shows `[lan-ip]`. The app lists exactly two forwards (443/TCP, 3478/UDP) to `[lan-ip]` and UPnP off. The router's WAN address equals `[public-ip]`, which is not CGNAT.

## Step 7. Cloudflare DNS and ddclient
`[public-ip]` can change, so `ddclient` on the host keeps the record current.

1. In the Cloudflare dashboard, open your domain, **DNS**, **Records**.
2. Add an **A record**: name = the subdomain part of `[headscale-url]`, IPv4 = `[public-ip]`, proxy status **DNS only** (grey cloud), TTL Auto. Headscale needs direct TCP and UDP, so never orange cloud.
3. No AAAA record for `[headscale-url]`. Delete one if it exists. The host listens on IPv4 only.
4. Add a **CAA** record on your domain: flags 0, tag `issue`, value `letsencrypt.org`. If the domain already has CAA records, keep them and add this one, so Headscale can get its certificate.
5. Make an **API token**: My Profile, API Tokens, Create Token, template **Edit zone DNS**. Permissions, two rows: **Zone → DNS → Edit** and **Zone → Zone → Read** (add the second row with **+ Add more**; ddclient reads the zone first to find its id). Zone resources: Include, Specific zone, your domain. That one zone only, for both rows. Copy the token once.
6. The token lives only on the host: never in the repo, a chat, an email or a command line. Install ddclient and `dig`: `sudo apt install ddclient bind9-dnsutils` (skip its setup questions; the file below replaces them).
7. Open the file with `sudo nano /etc/ddclient.conf`, replace its contents with these lines, and paste the token in place of `<token>`:
   ```
   daemon=300
   ssl=yes
   usev4=webv4
   protocol=cloudflare
   zone=<your-domain>
   login=token
   password=<token>
   [headscale-url]
   ```
   (Replace `[headscale-url]` with the real name here too. Check the field names against the installed ddclient version (A).)
8. Lock it down: `sudo chown root:root /etc/ddclient.conf && sudo chmod 0600 /etc/ddclient.conf`
9. `sudo systemctl enable --now ddclient`

- **Check**: `sudo stat -c '%a %U' /etc/ddclient.conf` shows `600 root`. `sudo ddclient -daemon=0 -verbose -noquiet` ends with `SUCCESS` (or "skipped: IP address was already set"). `dig +short A [headscale-url]` shows `[public-ip]`. `dig +short AAAA [headscale-url]` shows nothing. `dig +short CAA <your-domain>` includes `0 issue "letsencrypt.org"`.

## Step 8. Headscale
Headscale's service override (from the Netting package) reads its keys from `/etc/netting/secrets`, so the Netting package goes in here too. Step 10 finishes it.

1. Install Node.js 22 first: the package needs `nodejs (>= 22)`, and Ubuntu 24.04's own `nodejs` is older. Add NodeSource's apt repository for Node 22 by hand (their documented keyring and `nodistro` repository method, ISSUES 63): fetch their signing key into a keyring, add one sources line, then install:
   ```
   sudo apt install -y curl ca-certificates gnupg
   sudo install -d -m 0755 /etc/apt/keyrings
   curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | sudo gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg
   echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" | sudo tee /etc/apt/sources.list.d/nodesource.list
   sudo apt update
   sudo apt install -y nodejs
   node --version
   ```
   `node --version` must print `v22.` or later. `apt-cache policy nodejs` shows `deb.nodesource.com` as the source.
2. Build the Netting package on your dev PC (Linux, macOS or WSL, with Node.js 22.13 or later and pnpm 10), from this repository. Pick the version, for example `0.1.0-1`; it is `<version>` below:
   ```
   git clone https://github.com/grantblock/project_iron.git
   cd project_iron/products/netting
   pnpm install --frozen-lockfile
   cd install
   node --experimental-strip-types --input-type=module -e "import { buildDeb } from './src/build-deb.ts'; console.log((await buildDeb({ version: '<version>', outDir: 'out' })).path)"
   ```
   It prints the path of `out/netting-host_<version>_amd64.deb` (this is the same `buildDeb` the tests use). Copy it to the host's home folder:
   `scp out/netting-host_<version>_amd64.deb <admin>@[lan-ip]:~/`
3. fail2ban reads Headscale from the systemd journal (NR5; `backend = systemd`), so no log file is needed.
4. Download Headscale's release `.deb` (version 0.23 or later, `headscale_<version>_linux_amd64.deb`) from its GitHub releases page to the host, then install it and the Netting package (both are local files in your home folder):
   ```
   cd ~
   sudo apt install ./headscale_<version>_linux_amd64.deb
   sudo apt install ./netting-host_<version>_amd64.deb
   ```
5. Pick the tailnet's private name: `<name>.internal`, where `<name>` is a short word of your choice. It must not be your public domain. This is `[tailnet-domain]`. Write it down.
6. Copy the shipped template and fill it in:
   ```
   sudo cp /usr/share/netting/headscale-config.yaml.template /etc/headscale/config.yaml
   sudo nano /etc/headscale/config.yaml
   ```
   Replace `[headscale-url]` (twice), `[lan-ip]` and `[tailnet-domain]`. The embedded DERP, STUN on 3478, the Let's Encrypt certificate and the ACL at `/etc/netting/headscale-acl.json` are already set.
7. Start it and make your admin user:
   ```
   sudo systemctl enable --now headscale
   sudo headscale users create <admin>
   echo <admin> | sudo tee /etc/netting/headscale-admin-user
   sudo dpkg-reconfigure netting-host
   sudo systemctl restart headscale
   ```
   `<admin>` is lower case, `a-z 0-9 . _ -` only, with an optional trailing `@`. `dpkg-reconfigure` writes it into `/etc/netting/headscale-acl.json` as the owner (`<admin>@`, the form Headscale 0.23+ expects, A) of `tag:host`, `tag:pc` and `tag:phone`. The host has not joined the tailnet yet, so `dpkg-reconfigure` also says `core.env` was not written: that is expected here (Step 9 writes it). Until this step the shipped ACL still holds its admin-user placeholder; if `headscale` does not start before it, check `journalctl -u headscale` for a policy error and tell the Planner (host check, A).

- **Check**: `node --version` shows `v22.` or later. `dpkg -l netting-host` shows `ii` and the `<version>` of the `netting-host_<version>_amd64.deb` you copied. `systemctl is-active headscale` shows `active`. `sudo headscale users list` shows `<admin>`. `sudo grep -c '<admin>@' /etc/netting/headscale-acl.json` prints `3`. On a phone with Wi-Fi off, `https://[headscale-url]/health` opens with a valid certificate and shows `pass`.

## Step 9. Join the host to the tailnet
1. Install the Tailscale client from Tailscale's Linux install page (its apt repository).
2. Make a single-use key that carries the host tag. The tag comes from the key, so the host does not ask for it with `--advertise-tags`. The ACL's tag owner is the admin user from Step 8.7.
   `sudo headscale preauthkeys create --user <user-id> --tags tag:host --expiration 1h`
   `<user-id>` is your admin user's ID from `sudo headscale users list`. Headscale 0.26 and later take the numeric ID; 0.23 to 0.25 take the user name `<admin>` (A: check `headscale preauthkeys create --help` on the installed version).
3. Join, with the key from the last line. To keep the key off the command line, save it to a root-only file and pass `--authkey file:<path>` instead (A: needs a recent Tailscale client); it is single use and expires in 1 h either way.
   `sudo tailscale up --login-server https://[headscale-url] --authkey <key>`
4. If it hangs, the router may not loop back to its own public address. Add the line `[lan-ip] [headscale-url]` (real values) to `/etc/hosts` and try again (A).

- **Check**: `tailscale ip -4` shows one address in `100.64.0.0/10`. `sudo headscale nodes list` shows the host, online, with `tag:host` in its tags column.

## Step 10. Finish the netting-host package
You built it and installed it in Step 8 with `sudo apt install ./netting-host_<version>_amd64.deb`. Upgrades use the same command with the new file. Its postinst, run as root:
- creates the `netting` user, `/srv/netting` (0750) and `/etc/netting/secrets` (root, 0700);
- generates each missing key there at 0600, never overwriting one: `ca.key`, `session-signing.key`, `headscale-noise.key`, `headscale-derp.key`, and an empty `headscale-api.key`;
- builds the speech venv at `/opt/netting/speech` from `/usr/lib/netting/speech` (pip), and says whether it found the NVIDIA GPU;
- writes `/etc/netting/core.env` (`NETTING_TAILNET_IP=`, mode 0600) from `tailscale ip -4`, only for an address in `100.64.0.0/10`. Without one it writes nothing and leaves core stopped. Next to it goes `NETTING_TLS_HOSTNAME=`, the host's tailnet name (`[netting-host]`) from `tailscale status --json`; without a valid name it says so and core does not start its HTTPS binds;
- enables core, speech, `netting-speech.path`, Radicale and fail2ban; starts core and Radicale, arms `netting-speech.path`, and reloads fail2ban (Ubuntu's fail2ban package starts it);
- does not start speech. Speech needs core's speech token, which only first-run setup writes (Step 12). Until then systemd skips `netting-speech` ("start condition unmet"; not failed, no restart loop), and `netting-speech.path` waits for the token and starts speech once it exists.

Core binds the tailnet address and 127.0.0.1 on 443, and 127.0.0.1 on 3800 (plain HTTP, loopback only, for the speech service). Nothing of core listens on 3800 on any other address. Both 443 binds serve HTTPS with a host certificate from the Netting CA (`/etc/netting/secrets/ca.key`, which core only reads): it names `[netting-host]`, the tailnet address and `127.0.0.1`, lasts 90 days and is renewed by core before 30 days remain, without a restart. The CA's public certificate is kept in core's data folder under `/srv/netting` and served at `https://[netting-host]/ca.crt`.

At Step 8 the host had no tailnet address yet, so run it again now:
`sudo dpkg-reconfigure netting-host`

On first start, `netting-headscale-key.service` creates core's Headscale API key in `/etc/netting/secrets/headscale-api.key` (0600).

- **Check**: `sudo cat /etc/netting/core.env` shows `NETTING_TAILNET_IP=` and the `tailscale ip -4` address, and `NETTING_TLS_HOSTNAME=` and the host's tailnet name. `curl -sk https://127.0.0.1/api/v1/health` prints `{"ok":true,…}`. `sudo ls -l /etc/netting/secrets` shows five files, `-rw-------`. `sudo test -s /etc/netting/secrets/headscale-api.key && echo ok` prints `ok`. `systemctl is-active netting-core radicale fail2ban netting-speech.path` shows `active` four times. `systemctl is-active netting-speech` shows `inactive`, and `systemctl status netting-speech` says the start condition is unmet: that is correct until Step 12. `sudo fail2ban-client status` lists `netting-headscale` and `netting-tls-flood`; `sudo fail2ban-client status netting-headscale` shows `Journal matches: _SYSTEMD_UNIT=headscale.service`. `sudo headscale policy check --file /etc/netting/headscale-acl.json` accepts the ACL (A: on versions without `policy check`, `journalctl -u headscale` shows no policy error). `sudo ss -ltnp | grep -E ':(443|3800) '` shows core on `127.0.0.1:443`, the tailnet address `:443` and `127.0.0.1:3800`, and Headscale on `[lan-ip]:443`. The only `:3800` line is `127.0.0.1:3800` (not a wildcard `*:3800` and not the tailnet address).

## Step 11. Speech model hashes
Skip this step when `speech/netting_speech/install.py` has no placeholder hash left. If any speech file still ships with a placeholder hash (ISSUES 43; five at the time of writing), the model download refuses it until a real hash is pinned. This needs the host's network.

1. Download each file from its publisher, using the urls in `speech/netting_speech/install.py` (`MODELS`): Parakeet TDT 0.6B v3 (`parakeet-tdt-0.6b-v3.nemo`), the Kokoro-82M model, config and voices files, and `silero_vad.onnx` at commit `446da2ad` (`TESTER-NOTES.md`, NR3 host check).
2. `sha256sum <file>` for each. For the Hugging Face files, compare with the LFS `oid sha256` on the file's page.
3. Give the hashes to the Planner to pin in `install.py`. Install the rebuilt package with `sudo apt install ./netting-host_<version>_amd64.deb`.

- **Check**: Skipped, or `sha256sum` prints one line of 64 hex characters per file, and each matches the publisher's value. After the rebuilt package is in, the model download in Step 12 finishes without a `ChecksumError`. The download fetches from the publishers and does not use the speech token, so it may run before setup completes; speech itself only starts after setup completes (Step 12), so test speech only then.

## Step 12. First-run setup
1. From your PC, open an SSH tunnel to the host and keep that window open:
   `ssh -L 8443:127.0.0.1:443 <admin>@[lan-ip]`
   Then open `https://localhost:8443/setup` in the PC's browser. The tunnel ends on the host's 127.0.0.1, so core treats you as loopback. Expect one certificate warning until your PC trusts the Netting CA (you can download it from `https://localhost:8443/ca.crt`); accept it for this page. To test from the host itself (a server install has no browser): `curl -sk https://127.0.0.1/setup | grep -c 'Netting setup'` prints a number above `0` (`-k` because the host does not trust the Netting CA either).
2. The page answers on loopback only, and only until setup is done. Put no local reverse proxy in front of core while first-run is on: its requests would reach core from 127.0.0.1 and pass as loopback.
3. Create the admin user (it takes a name only). In the page, type the admin's name and press **Create the admin**. Without a browser, send this on the host itself instead (loopback only):
   ```
   curl -sk -w ' %{http_code}\n' -X POST -H 'content-type: application/json' -d '{"name":"<admin>"}' https://127.0.0.1/setup/admin
   ```
   It prints `{"user":{"id":"…","name":"<admin>","role":"admin"},"pairingCode":"…","expiresAt":"…"} 201`. The page shows the same pairing code. It is shown once and is valid for 10 minutes; core stores only its hash and never logs it. A second create answers `409` with `admin_exists` and changes nothing.
4. Pair your PC now with that pairing code (the Netting app on the PC asks for it; it calls `POST /api/v1/devices/pair`). Pairing is how you sign in as the admin. Do it before you finish setup and before the code expires.
   If the code expired (or you lost it) before you paired, get a new one: press **New code** in the page, or send this on the host itself (loopback only):
   `curl -sk -w ' %{http_code}\n' -X POST -H 'content-type: application/json' -d '{}' https://127.0.0.1/setup/admin/code`
   It prints `{"pairingCode":"…","expiresAt":"…"} 201`: a new one-time code for the admin, valid 10 minutes, never logged. Every earlier unused code stops working. A `409` with `no_admin` means no admin exists yet: go back to 3. After setup is done it answers `404`.
5. Later, in the hub: confirm the CA, confirm the data disk (`/srv/netting`), set the AI service and its key (it goes to the secret store), download the speech models.
6. fail2ban never bans loopback or the tailnet (`100.64.0.0/10`). To also never ban your LAN, write its subnet (one IPv4 CIDR) and reconfigure; do not edit the jail file:
   `echo [lan-subnet] | sudo tee /etc/netting/lan-subnet && sudo dpkg-reconfigure netting-host`
   An invalid CIDR is ignored with a warning (reconfigure still exits 0); check `sudo fail2ban-client get netting-headscale ignoreip` lists it.
7. End setup: press **Finish setup** in the page, or send this on the host itself (loopback only). The page's Finish button sends the same request:
   ```
   curl -sk -w ' %{http_code}\n' -X POST -H 'content-type: application/json' -d '{}' https://127.0.0.1/setup/complete
   ```
   It prints `{"ok":true} 200`. A `409` with `no_admin` means no admin user exists yet: go back to 3.

`POST /setup/complete` first writes the speech token `speech-ai.token` in core's state folder `/var/lib/netting` (0600, owned by `netting`), then `/var/lib/netting/setup-done`. `netting-speech.path` sees the token and starts speech. From then on `/setup`, `/setup/admin` and `/setup/admin/code` are gone for good (restarting core does not bring them back), and a repeat of the `/setup/complete` POST returns `200` and writes nothing.

- **Check**: `test -e /var/lib/netting/setup-done && echo done` prints `done`. `sudo ls -l /var/lib/netting` shows `speech-ai.token` as `-rw-------` owned by `netting netting`. Within a few seconds `systemctl is-active netting-speech` shows `active`, with no manual start. `curl -sk -o /dev/null -w '%{http_code}' https://127.0.0.1/setup` on the host prints `404`. Your PC is paired: in the Netting app on the PC, the signed-in user is `<admin>` with role admin (`GET /api/v1/me`). A new `/setup/admin` on the host prints `404`, so no second admin can be made this way.

## Step 13. Rotate core's API key
Core's Headscale API key lasts 365 days. Rotate it before then, and whenever it may have leaked. After setup, `netting-headscale-key.service` is skipped (it only runs while `/var/lib/netting/setup-done` is missing), so run the script as root instead:

1. `sudo headscale apikeys list` and note the prefix of the current key: `<old-prefix>`.
2. Empty the file (the script never replaces a non-empty key), make a new key, restart core:
   ```
   sudo truncate -s 0 /etc/netting/secrets/headscale-api.key
   sudo /usr/lib/netting/netting-headscale-key
   sudo systemctl restart netting-core
   ```
3. Expire the old key: `sudo headscale apikeys expire --prefix <old-prefix>`

- **Check**: `sudo test -s /etc/netting/secrets/headscale-api.key && echo ok` prints `ok`. `sudo headscale apikeys list` shows the new key, and the old one expired. The hub's Services tab shows Headscale green.

## Step 14. Reboot test
1. `sudo reboot`. Do not type anything at the console.
2. The system disk unlocks from the TPM without the passphrase, and the mirror unlocks from its key file.

- **Check** (NA1):
  - The host reaches the login prompt with no passphrase prompt.
  - `cat /proc/mdstat` shows `[UU]`. `findmnt /srv/netting` shows the mirror.
  - `nvidia-smi` shows the GPU.
  - `systemctl is-active headscale tailscaled netting-core netting-speech radicale fail2ban ddclient` shows `active` seven times. `netting-speech` is `active` only once Step 12 has written the speech token; before that it is `inactive` (start condition unmet), which is expected. `sudo fail2ban-client status` lists both Netting jails; `sudo fail2ban-client get netting-headscale ignoreip` includes `[lan-subnet]` if you set it.
  - `tailscale ip -4` shows the same address as `/etc/netting/core.env`.
  - The hub's Services tab is all green: core, Headscale and DERP, speech, CalDAV, fail2ban, CA.

Removing `netting-host` stops and disables its services and Radicale. Data, the `netting` user and `/etc/netting/secrets` are kept, also on purge.

## Each PC (§7.2)
1. Hub: **Add device -> PC**. Note the pairing code and the single-use Headscale key.
2. Join the tailnet: `tailscale up --login-server https://[headscale-url] --authkey <key> --advertise-tags tag:pc`. Until NR5 gives `tagOwners` a real admin user, Headscale refuses `--advertise-tags`; then make the key on the host with `--tags tag:pc` as in Step 9 and leave `--advertise-tags` off.
3. Download the Agent from `https://[netting-host]/install` (tailnet only). Windows: the offline installer (resedit route, no Wine). Linux: `sudo apt install ./netting-agent_<version>_amd64.deb`.
4. Agree to trust the Netting CA when asked, then enter the pairing code. The token goes to Credential Manager or libsecret.
5. Agent settings: clip capture on, no authorized folders, VNC on request off (A).
6. Open each app once and allow it in the Agent.
7. Check: the PC shows online in the hub within 5 s (NA16 for install and uninstall).

## Phone and iPad (§7.3)
1. Tailscale app, custom control server `https://[headscale-url]`.
2. Scan the hub's QR (`tag:phone`).
3. Install and fully trust the Netting CA profile.
4. Open `https://[netting-host]/hoard/`, scan the pairing code, name the phone.

## Desktop browser (§7.4)
A tailnet PC with the CA trusted opens `https://[netting-host]/` and pairs with a code as a `browser` device.

## What the ACL allows (§6)
- `tag:phone` -> `tag:host:443` only.
- `tag:pc` -> `tag:host:443`; VNC to another PC only while a remote session is live (core adds the rule).
- `tag:host` -> every PC. Nothing reaches a phone.
