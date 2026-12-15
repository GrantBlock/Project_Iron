# 1. Join a Windows PC to Headscale

Draft (not yet approved by Grant). 2026-12-12.

## What it is for

Puts a Windows PC on Grant's own tailnet, controlled by Headscale on `[netting-host]` and not by tailscale.com. Every other guide needs this one first. Do it on `[pc-1]` (desk laptop) and `[pc-2]` (work laptop).

## Works today / waits

| Part | Status |
| --- | --- |
| Tailscale client signed in to Headscale with a pre-auth key | **Works today**, once Headscale runs on the host (`netting-host-install.md`, SPEC 7.1 step 5) |
| Making the key by hand on the host (`headscale preauthkeys create`) | **Today's way.** The hub's **Add device** will make it (waits for Netting core) |
| Shatter's **Connect** / **Disconnect** buttons | **Likely broken after this guide (A).** Shatter 0.1.0 runs a bare `tailscale up`, and the client usually refuses a bare `up` once `--login-server` is set ("requires mentioning all non-default flags"). Use the Tailscale tray icon instead. Shatter Run 2 S1 fixes it. Shatter still reads the state and the Nodes list |
| Interim ACL rules for PC-to-PC app traffic | **Draft**, needed until Netting core manages the rules (below) |

## Prerequisites

- Headscale running on `[netting-host]` at `https://[headscale-url]`, with a Let's Encrypt certificate (host guide).
- SSH, or a keyboard and screen, on `[netting-host]` to make the key.
- Admin rights on the PC to install the client. **`[pc-2]` is a work laptop:** check whether IT allows Tailscale on it (A).
- Off-site use (the work laptop on the road) also needs the router forwards (443/TCP, 3478/UDP) and a public WAN IPv4 (SPEC 7.0).

## Steps

### On the host: make a single-use key

1. On `[netting-host]`, find the user's id: `sudo headscale users list`.
2. Make a key that expires in an hour:
   ```
   sudo headscale preauthkeys create --user [user-id] --expiration 1h --tags tag:pc
   ```
   (A) Flags as of Headscale 0.26; check `headscale preauthkeys create --help` on the day. Without `--reusable`, the key works once.
3. Copy the key to the PC by hand or with a password manager. Don't put it in a chat, an email or a file in this repository.

### On the PC: install and join

4. Download the Windows client from `https://tailscale.com/download/windows` and install it.
5. When the tray app offers to **Log in**, close that window. It would sign in to tailscale.com, not Headscale.
6. Open a terminal (PowerShell) and join. Use a tailnet name with no spaces, `[pc-1]` or `[pc-2]`:
   ```
   tailscale up --login-server=https://[headscale-url] --authkey=<key> --advertise-tags=tag:pc --hostname=[pc-1]
   ```
   If it says "Access denied", run the terminal as administrator.
7. `[pc-1]` only, optional: add `--unattended` so the tailnet stays up when you sign out of Windows. It doesn't help while the laptop sleeps.

### Interim ACL (Draft, for the host's ACL file)

Draft (not yet approved by Grant): until Netting core updates the rules for each remote session (SPEC 6, N24), the ACL file also needs PC-to-PC rules for the apps installed today. Otherwise Shatter (3600), Frag (3700) and VNC (5900) are blocked between PCs.

```hujson
{
  "tagOwners": {
    "tag:host":  ["[headscale-user]@"],
    "tag:pc":    ["[headscale-user]@"],
    "tag:phone": ["[headscale-user]@"]
  },
  "acls": [
    // N24, unchanged
    { "action": "accept", "src": ["tag:pc", "tag:phone"], "dst": ["tag:host:443"] },
    { "action": "accept", "src": ["tag:host"],            "dst": ["tag:pc:*"] },
    // Interim: the 0.1.0 apps, until Netting core manages app traffic
    { "action": "accept", "src": ["tag:pc"], "dst": ["tag:pc:3600,3700,5900"] }
  ]
}
```

To scan dev web ports with Shatter's **Open port**, add them to the last rule, for example `3000,5173,8080,8088`. Reload Headscale after a change: `sudo systemctl restart headscale` (A).

## Check

On the PC:
- `tailscale status` lists this PC, `[netting-host]` and every other joined PC.
- `tailscale debug prefs` shows `"ControlURL": "https://[headscale-url]"`, not `controlplane.tailscale.com`.
- `tailscale ping [netting-host]` answers. "via DERP" is fine; "direct" is better.
- `tailscale ip -4` gives this PC's 100.x address. Note it in your own notes as `[pc-1-ip]` / `[pc-2-ip]`.

On the host: `sudo headscale nodes list` shows the PC online with `tag:pc`.

In Shatter: the header's status light reads **Connected**, and Nodes lists the other PCs.

## Undo

1. On the PC: `tailscale logout`, then uninstall Tailscale from **Settings → Apps**.
2. On the host: `sudo headscale nodes list`, then `sudo headscale nodes delete --identifier <id>`.
3. An unused key expires on its own after an hour. To end it sooner: `sudo headscale preauthkeys expire --user [user-id] <key>` (A).
