# Netting Agent: Windows offline installer (script spec)

SPDX-License-Identifier: AGPL-3.0-only

Status: spec only (NT14). The build runs on Windows or in CI on a later ticket; the cloud run does not build or execute it. NA16 is checked by Grant (`TESTER-NOTES.md`, Windows checks).

## Route
- **resedit route, no Wine.** The installer is a Node single-executable (SEA) Agent plus a small installer script. Version info, icon and manifest are written into the `.exe` with `resedit` (pure JavaScript PE resource editor), so the build needs no Wine, no `rcedit.exe` and no Windows SDK.
- **Offline.** The installer carries everything it needs: the Agent executable, the Netting root CA certificate fetched at build time from the user's own host, and the uninstaller. It downloads nothing at install time. It is served from `https://[netting-host]/install` on the tailnet only.

## Build steps (script, later ticket)
1. Build the Agent bundle (`products/netting/agent`) and package it as a Node SEA executable.
2. Run `resedit` on the executable: `FileVersion`/`ProductVersion` from the package version, `ProductName` "Netting Agent", `CompanyName` [publisher], icon, and an `asInvoker` manifest (per-user install, no admin needed).
3. Wrap the Agent, the installer script and the uninstaller in one self-extracting `.exe`; patch its resources the same way with `resedit`.
4. Code signing: [signing certificate] (A: unsigned for Run 1; SmartScreen will warn).

## Install flow
1. Copy the Agent to `%LOCALAPPDATA%\Netting\Agent\` (per user).
2. **Consent before the CA.** Show the Netting root CA's name and fingerprint and ask the user to agree. Only on "I agree" add it to the current user's Trusted Root store (`CurrentUser\Root`). On "No", continue without it and tell the user the hub will not open until the CA is trusted.
3. Ask for the pairing code from the hub (**Add device -> PC**), pair, and store the device token in **Windows Credential Manager** (generic credential, target `Netting/[pc-1]`). Never in a file or the registry.
4. Register autostart for the current user (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`) and an entry in Apps & features with an uninstall command.
5. Start the Agent. Defaults per SPEC §7.2 step 5 (clip capture on, no folders authorized, VNC on request off).

## Uninstall
A clean uninstall removes everything the install added:
- stops the Agent and removes the autostart entry and the Apps & features entry;
- deletes the Credential Manager credential;
- removes the Netting root CA from `CurrentUser\Root` (asks first);
- deletes `%LOCALAPPDATA%\Netting\Agent\` (the user may keep the logs).

## Not in this spec
UltraVNC packaging (NT11), the Electron desktop app installer (NT13), code-signing certificate choice (Grant).
