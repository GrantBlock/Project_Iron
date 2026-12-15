# Setup guides: connecting the devices to the Netting host

2026-12-12 · Planner (Irileth) for Grant. Status: **Draft (not yet approved by Grant)**.

These guides connect every device to the Netting host (the Boxx) and get the apps that are installed today (Shatter, Frag and Collide 0.1.0) talking to each other. The host install itself is `netting-host-install.md`, written in another chat. Where these guides need something from it (the Headscale URL, the CA file, the ACL file), they use a placeholder.

**This repository is public.** Every name, address and key here is a placeholder. Write the real values in your own notes, never in this folder.

## Devices (Grant 2026-12-12)

| Placeholder | Device | Job | On |
| --- | --- | --- | --- |
| `[netting-host]` | The Boxx, Linux (Netting OS) | Netting host: Headscale, DERP, and later Netting core and the local model | Always |
| `[pc-1]` | Windows laptop, main desk PC | Main work PC. **Temporary Shatter host (3600) and Frag Shared host (3700)** until the Boxx takes over | Put to sleep every night |
| `[pc-2]` | Windows work laptop | Mobile PC, carried everywhere; nothing is stored on it. Connected PC only | On and off, charging on and off |
| `[android-phone]` | Android phone | Personal phone, also used for work. Hoard later | — |
| `[ipad]` | iPad | Work tablet: notes, second screen, photogrammetry and LiDAR room layouts. Hoard later | — |

Other placeholders: `[headscale-url]` (Headscale's public name), `[headscale-user]` / `[user-id]` (the Headscale user), `[pc-1-ip]` (`[pc-1]`'s tailnet IPv4, 100.x.x.x), `[netting-ca.crt]` (the CA's public root certificate).

## Order

| # | Guide | Devices | Works today? |
| --- | --- | --- | --- |
| 1 | [Join a Windows PC to Headscale](01-join-windows-pc-to-headscale.md) | `[pc-1]`, `[pc-2]` | **Yes**, once the host runs Headscale. Shatter's own Connect button likely fails afterwards (see the guide) |
| 2 | [Trust the private CA](02-trust-private-ca.md) | All | **Waits for Netting core**: core makes the CA at first-run setup. Nothing uses it before then |
| 3 | [Shatter: host and connected PCs](03-shatter-host-and-connected-pcs.md) | `[pc-1]`, `[pc-2]` | **Yes**: host, sessions, clips, Collide transfer, summaries, viewing this PC's own screen. **Waits**: viewing another PC's screen (Shatter) |
| 4 | [Frag Shared host and its engine](04-frag-shared-host-and-engine.md) | `[pc-1]`, `[pc-2]` | **Yes**: the engine as Claude on each PC, Frag host mode on `[pc-1]` for itself. **Waits**: `[pc-2]` reaching the Shared host (Frag fix), the Netting core engine (core) |
| 5 | [Collide on the network](05-collide-on-the-network.md) | `[pc-1]`, `[pc-2]` | **Yes**, through Shatter. Collide has no network server of its own yet |
| 6 | [A phone on the tailnet](06-phone-on-the-tailnet.md) | `[android-phone]`, `[ipad]` | **Yes**: the tailnet join. **Waits**: the QR key, pairing and Hoard (Netting core, Hoard) |
| 7 | [Troubleshooting](07-troubleshooting.md) | All | — |

## What each later piece takes over

| When this lands | It replaces |
| --- | --- |
| **Netting core** (queue item 6) | Hand-made pre-auth keys (the hub's Add device), the interim ACL rules, the hand-trusted CA (the Agent installer does it), Frag's direct-Claude engine (core's AI router), the Shatter host on `[pc-1]` (Shatter sessions move to core, Netting SPEC 3.3) |
| **Netting Agent** (with core) | Shatter's and Frag's own access passwords (device tokens), VNC on request for every PC |
| **Jolt** (queue item 3) | Shatter's own clipboard on 3600 (Shatter Run 2 S5) |
| **Shatter Run 2** | Connect with `--login-server` (S1), UltraVNC settings file (S8) |

## Format of each guide

What it is for · Works today / waits · Prerequisites · Steps · Check · Undo. Marks: (A) = an assumption to check on the day; `Draft (not yet approved by Grant):` = a suggestion.
