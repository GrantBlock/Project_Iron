# 3. Shatter: host PC and connected PCs

Draft (not yet approved by Grant). 2026-12-12. Shatter 0.1.0 (Run 1).

## What it is for

One PC runs the **Shatter host** on port 3600. It holds the sessions, the communal clipboard, the Shatter files and the VNC bridge. Every other PC runs Shatter as a **Connected PC** against it. For now (Grant 2026-12-12):

| PC | Shatter role |
| --- | --- |
| `[pc-1]` desk laptop | **Shatter host**, temporary. It sleeps every night, so the host is away overnight, and Connected PCs show it as away |
| `[pc-2]` work laptop | **Connected PC**. Nothing is stored on it: the sessions live on `[pc-1]` |
| `[netting-host]` | Later. Shatter sessions move to Netting core (SPEC 3.3), so Shatter's own host on the Boxx isn't planned |

## Works today / waits

| Part | Status |
| --- | --- |
| Host on 3600 with an access password; Connected PC sees the same sessions | **Works today** |
| Collide snips and Markdown sent to the host (guide 5); clips, Pin, Pull; Claude Code summaries | **Works today** |
| Viewing **this PC's own** screen through UltraVNC | **Works today, unverified (A)**: Shatter runs `winvnc.exe -settings <file> -run`, still to be checked on Windows (TESTER-NOTES T8) |
| UltraVNC installed on each PC (Grant 2026-12-12: set it up now) | **Do it now**, so it's ready |
| Viewing **another PC's** screen | **Waits for Shatter.** 0.1.0 starts UltraVNC only on the same PC, and can't send a password to a VNC server it didn't start. No Run 2 task covers it yet |
| Connect with Headscale's `--login-server` | **Waits for Run 2 S1.** Use the Tailscale tray icon (guide 1) |
| Sessions, VNC on request and tokens through Netting core and the Agent | **Waits for Netting core and the Agent** |

## Prerequisites

- Guide 1 done on both PCs, the tailnet up, and the interim ACL rule allowing `tag:pc` → `tag:pc:3600,5900`.
- Shatter 0.1.0 installed on both PCs (it is).
- `[pc-1-ip]` known: `tailscale ip -4` on `[pc-1]`.

## Steps

### A. Host: `[pc-1]`

1. **Firewall first.** Do this before Shatter starts its host, so Windows' own prompt doesn't make a block rule. In an admin PowerShell:
   ```
   New-NetFirewallRule -DisplayName "Shatter host 3600 (tailnet)" -Direction Inbound -Protocol TCP -LocalPort 3600 -RemoteAddress 100.64.0.0/10 -Action Allow -Profile Any
   ```
   If Windows still asks "Allow Shatter on…", click **Allow**, not Cancel. Cancel makes a block rule, and a block rule beats this allow rule (troubleshooting).
2. Connect the tailnet from the Tailscale tray. In Shatter, the header light should read **Connected**. The host listens on this PC's 100.x address **only while the light reads Connected**, and on 127.0.0.1 otherwise (ISSUES 6).
3. **Settings → This computer**:
   - Mode: **Shatter host**.
   - **Access password**: a long one, kept in your password manager. Shatter keeps only a salted hash. The host doesn't start until this is set.
   - **Save location**: the default `%USERPROFILE%\Shatter\sessions` is fine.
4. **Settings → Clipboard**: clip count (5–15, default 10) and storage limit (default 250 MB), plus the **Claude Code project folders** on this PC.
5. **Settings → Remote viewing**: **VNC ports** `5900`, and the **Control rule** text. **UltraVNC settings file**: the path from part C, step 4.
6. **Settings → Open port**: **Saved ports**, for example `[pc-2]:5900`.
7. Click **Save** in the Settings bar.

### B. Connected PC: `[pc-2]`

1. **Settings → This computer**: Mode **Connected PC**. Host address `[pc-1-ip]:3600`. Use the 100.x address rather than a name: Headscale's MagicDNS names depend on the host's DNS settings (A).
2. Enter the host's **access password**. Shatter stores it encrypted with Windows (safeStorage), and refuses to store it if Windows can't encrypt.
3. **Save**.
4. `[pc-2]` needs no firewall rule for 3600: it only connects out.

### C. UltraVNC on each PC (Grant 2026-12-12: set it up now)

D18: VNC runs **only on request**, never as a service left running.

1. Download UltraVNC from `https://uvnc.com/downloads/ultravnc.html` and run the installer.
2. Choose the **UltraVNC Server** (the viewer is optional). **Untick "Register UltraVNC Server as a system service"** and any "start service" option.
3. Open **UltraVNC Server Settings** (Start menu; or `winvnc.exe -settings` (A)):
   - **Authentication**: set a VNC password. Classic VNC sign-in uses only the first **8 characters**, so the tailnet and the firewall do the real protecting.
   - **Ports**: untick Auto, Main (VNC) port **5900**. Turn the built-in Java viewer / HTTP port off.
   - **Connection**: "Allow loopback connections" on (Shatter's own-PC view dials this PC).
   - Optional, (A) check the syntax in UltraVNC's docs: **AuthHosts** limited to the tailnet range.
   - Save. Note where it saved `ultravnc.ini`. In application mode that's usually `C:\Program Files\uvnc bvba\UltraVNC\ultravnc.ini` (A).
4. Put that full path in **Shatter → Settings → Remote viewing → UltraVNC settings file**. Without it, Shatter won't start UltraVNC (ISSUES 16).
5. **Firewall for 5900**, in an admin PowerShell. Only the Shatter host's bridge needs to reach a remote PC's VNC:
   - On `[pc-2]`, allow `[pc-1]` only:
     ```
     New-NetFirewallRule -DisplayName "UltraVNC 5900 (Shatter host only)" -Direction Inbound -Protocol TCP -LocalPort 5900 -RemoteAddress [pc-1-ip] -Action Allow -Profile Any
     ```
   - On `[pc-1]`, the host: no inbound rule is needed for its own screen (the bridge dials itself).
   - If the UltraVNC installer added its own wide-open firewall rule, disable it in `wf.msc` (A).
6. **Password match, (A), unverified.** Shatter's helper sends the password stored in Windows Credential Manager as **`Shatter VNC`**, while UltraVNC checks the one in `ultravnc.ini` (ISSUES 16). If the own-PC view asks for a password or fails to sign in: **Control Panel → Credential Manager → Windows Credentials → Shatter VNC → Edit**, and set it to the UltraVNC password. Tell Hrongar if this doesn't work.
7. `[pc-2]` is a work laptop: check that IT allows a VNC server on it (A).

## Check

- `[pc-1]`: `netstat -ano | findstr :3600` shows `[pc-1-ip]:3600 LISTENING`, not `0.0.0.0:3600`.
- `[pc-2]`: the session list matches `[pc-1]`'s. A session made on one shows on the other within 5 s.
- Copy a reply in the Claude app on `[pc-2]`, then **Pin** it: it shows in the Clipboard on `[pc-1]` within 2 s.
- Own-PC VNC, on each PC: add a `vnc` shortcut to this PC's own tailnet name, then open it. The screen shows in **View only**. `netstat -ano | findstr :5900` shows UltraVNC listening. **Disconnect**, and `winvnc.exe` is gone from Task Manager.
- Remote VNC (`[pc-1]` → `[pc-2]`): expected to fail in 0.1.0 with a password message. That's the known gap, not a setup fault.

## Undo

- **Connected PC:** Settings → Mode, back to the default; the stored host password goes with it (A). Or uninstall Shatter: `%APPDATA%\Shatter\` stays, so delete it by hand to remove everything.
- **Host:** Settings → Mode, off host. Sessions stay in `%USERPROFILE%\Shatter\sessions\` until you delete them. **Export as zip** first if you want them later.
- **Firewall:** `Remove-NetFirewallRule -DisplayName "Shatter host 3600 (tailnet)"` and `Remove-NetFirewallRule -DisplayName "UltraVNC 5900 (Shatter host only)"`.
- **UltraVNC:** uninstall it from Settings → Apps. Delete the **Shatter VNC** entry in Credential Manager.
