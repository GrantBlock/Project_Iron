# 7. Troubleshooting

Draft (not yet approved by Grant). 2026-12-12. Symptom → likely cause → fix. "(known)" = a gap in the 0.1.0 builds, not a setup fault.

## Tailnet and Headscale

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `tailscale up` opens a tailscale.com sign-in page | `--login-server` missing, or the tray's Log in was used | `tailscale logout`, then guide 1 step 6 with `--login-server=https://[headscale-url]` |
| `tailscale up` says the key is invalid or expired | Single-use key already used, or past `--expiration` | Make a new key on the host (guide 1 step 2) |
| Joins off-site but **not at home** (or the reverse) | Home: the router doesn't loop the public name back (NAT loopback). Off-site: no forwards, or CGNAT | Home: a local DNS entry for `[headscale-url]` → the host's LAN address (router or `hosts` file, (A)). Off-site: SPEC 7.0 R1 and R3 |
| `tailscale status` shows a PC offline | It's asleep (`[pc-1]` every night), Tailscale is stopped, or no network | Wake it. Tray → Connect. `[pc-1]` can't serve 3600/3700 while asleep |
| `tailscale ping` works but an app port times out | Headscale ACL blocks it, or Windows Firewall does | Guide 1 interim ACL rule for that port; firewall rule in guides 3–4; check below |
| Everything is "via DERP", never direct | UDP blocked on that network (common on work and hotel Wi-Fi) | Works, only slower. `tailscale netcheck` shows the reason |
| Shatter **Connect** shows an error mentioning "non-default flags" or `--login-server` (known) | Shatter 0.1.0 runs a bare `tailscale up` (A) | Use the Tailscale tray to connect. Fixed by Shatter Run 2 S1 |

## Windows Firewall

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| The port rule exists, but the other PC still can't connect | Clicking **Cancel** on Windows' "Allow access" prompt made a **block** rule for `Shatter.exe` / `Frag.exe`. Block rules beat allow rules | `wf.msc` → Inbound Rules → sort by name → delete the Block rules for Shatter or Frag. Restart the app |
| Not sure which rules apply | — | `Get-NetFirewallRule -DisplayName "*Shatter*","*Frag*","*VNC*" \| Format-Table DisplayName,Enabled,Action` |
| Work laptop rules vanish or don't apply | Company policy manages the firewall (A) | Ask IT. `[pc-2]` needs only outbound connections, plus inbound 5900 from `[pc-1]` for VNC |

## Shatter (3600)

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Connected PC can't reach the host | The host's light isn't **Connected**: the host listens on 127.0.0.1 until it is (ISSUES 6) | On `[pc-1]`, connect the tailnet. `netstat -ano \| findstr :3600` should show `[pc-1-ip]:3600` |
| 401 or "wrong password" | Access password differs, or a Connected PC's stored copy is stale | Set it again on the Connected PC (Settings → This computer) |
| "Can't store the password" | Windows couldn't encrypt it (safeStorage) | Sign in to Windows with a normal account (not a temporary profile), then retry (A) |
| Collide snip never arrives | Folder not watched, no session in front (it went to **Unsorted**), or it was there before watching began | Guide 5 steps 2–3. Save it again |
| VNC: "Shatter does not start UltraVNC" | **UltraVNC settings file** is empty | Guide 3 C step 4 |
| VNC to this PC asks for a password or fails to sign in | Credential Manager's `Shatter VNC` ≠ the UltraVNC password (A) | Guide 3 C step 6 |
| VNC to **another** PC fails with a password message (known) | 0.1.0 can't send a password to a server it didn't start | Waits on Shatter. Nothing to fix in setup |
| `netstat` shows `0.0.0.0:5900` | UltraVNC is listening on every network | Fix the ports and AuthHosts in `ultravnc.ini`; keep the 5900 firewall rule scoped to `[pc-1-ip]` |
| UltraVNC keeps running after Disconnect | It was started outside Shatter, or as a service | Shatter stops only a server it started. Turn the service off (guide 3 C step 2) |

## Frag (3700 and the engine)

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `[pc-2]` can't reach the Frag host (known) | 0.1.0 binds 127.0.0.1 only (ISSUES 11) | Waits for a Frag fix. Use Local threads meanwhile |
| 421 from the Frag host | A host name was used | Use `[pc-1-ip]` (ISSUES 13) |
| "AI off: no Netting host, and this PC is not connected to Claude" | Claude Code isn't signed in, or isn't found | `claude auth status`; guide 4 A |
| "CLI missing" with an npm install | Only `claude.cmd` is on the PATH | Set **Claude Code path** (guide 4 A step 4) |
| Shared threads stuck "waiting for host" | `[pc-1]` asleep or off the tailnet | Wake `[pc-1]`. They sync on their own |

## Phones

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| The app can't find the custom server option | Menus differ by app version (A) | iPad: the Settings app → Tailscale. Android: the ⋮ / account menu |
| Connected at home, not on cellular | Router forwards or CGNAT | SPEC 7.0 R1, R3 |
| Certificate warning on `https://[netting-host]/` | CA not trusted, or iPad full trust not turned on | Guide 2 (after Netting core) |

## Useful commands

| Where | Command | Shows |
| --- | --- | --- |
| PC | `tailscale status` · `tailscale ip -4` · `tailscale ping <node>` · `tailscale netcheck` · `tailscale debug prefs` | Peers, own address, path, DERP and UDP, control server |
| PC | `netstat -ano \| findstr ":3600 :3700 :5900"` | What listens where |
| PC | `Test-NetConnection [pc-1-ip] -Port 3600` | Whether a port is reachable from this PC |
| Host | `sudo headscale nodes list` · `sudo journalctl -u headscale -n 100` | Nodes and tags; Headscale's log |

When reporting a problem, give the command output with every address and name replaced by its placeholder. The repository is public.
