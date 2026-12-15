# 6. A phone or tablet on the tailnet (for Hoard later)

Draft (not yet approved by Grant). 2026-12-12.

## What it is for

Puts `[android-phone]` and `[ipad]` on the tailnet now, so they're ready for Hoard. Hoard is a web app that talks to Netting core on `[netting-host]:443` and nothing else. Phones never reach a PC directly (ACL `tag:phone` → `tag:host:443` only, SPEC 6).

## Works today / waits

| Part | Status |
| --- | --- |
| Tailscale app signed in to Headscale, with a hand-made key or by registering the phone on the host | **Works today**, once Headscale runs and is reachable from the phone's network |
| The hub's **Add phone** QR with a single-use `tag:phone` key (Hoard OPEN-5) | **Waits for Netting core** |
| Trusting the CA (guide 2) | **Waits for Netting core** |
| Pairing code, device token, Hoard itself | **Waits for Netting core and Hoard Run 1** |
| Opening anything on the phone | Nothing answers yet. 443 on the tailnet is Netting core's, and the PC apps (3600, 3700) are blocked for phones by the ACL, as designed |

## Prerequisites

- Headscale on `https://[headscale-url]`. **Off home Wi-Fi** (cellular) it also needs the router forwards and a public WAN IPv4 (SPEC 7.0).
- SSH to `[netting-host]` for the key or the registration.
- The ACL with the `tag:phone` rule (guide 1).

## Steps

### On the host: a single-use phone key

1. `sudo headscale preauthkeys create --user [user-id] --expiration 1h --tags tag:phone` (A, Headscale 0.26 flags).

### Android (`[android-phone]`)

2. Install **Tailscale** from Google Play. Don't sign in with Google, Microsoft or the other offered accounts.
3. In the app's menu (⋮ or the account screen) choose the option to use an **alternate / custom server**, and enter `https://[headscale-url]`. (A) Menu names change between app versions.
4. Choose **Use an auth key** (in the same menu (A)) and paste the key. Otherwise follow step 7 (register on the host).
5. Allow the VPN connection when Android asks.

### iPad (`[ipad]`)

6. Install **Tailscale** from the App Store. Set the custom server, either in the app before signing in (its ⋯ / gear menu (A)), or in the **Settings app → Tailscale → Alternate Coordination Server URL**: `https://[headscale-url]`. Then tap **Log in** in the app.
7. If the app shows a Headscale web page with a `headscale nodes register` command instead of asking for a key, run it on the host with your user, then tag the node:
   ```
   sudo headscale nodes register --user [headscale-user] --key <key shown on the page>
   sudo headscale nodes list
   sudo headscale nodes tag --identifier <id> --tags tag:phone
   ```
   (A) Command shapes as of Headscale 0.26.
8. Allow the VPN configuration when iPadOS asks.

### Both

9. Give each a tailnet name: `[android-phone]`, `[ipad]` (`sudo headscale nodes rename --identifier <id> [ipad]` (A)).
10. VPN battery and always-on settings are your choice. Hoard shows "Open Tailscale and connect" when the tailnet is off.

## Check

- The Tailscale app shows **Connected**, and its device list includes `[netting-host]`.
- On the host, `sudo headscale nodes list` shows the phone online with `tag:phone`.
- **On cellular** (Wi-Fi off), the app still connects. If it does at home but not on cellular, the router forwards or CGNAT are the cause (troubleshooting).
- The PCs don't answer from the phone (e.g. `http://[pc-1-ip]:3600` times out). That's the ACL working.

## Undo

- In the app: **Log out**, then delete the app. iPad: Settings → General → VPN & Device Management → remove the Tailscale VPN profile if it stays.
- On the host: `sudo headscale nodes delete --identifier <id>`.
