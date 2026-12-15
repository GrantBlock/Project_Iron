# 2. Trust the private CA (Windows, iPad, Android)

Draft (not yet approved by Grant). 2026-12-12.

## What it is for

Netting core serves HTTPS on the tailnet with its own certificate authority (CA). The CA is built into core: its root is valid 10 years, and the host certificates last 90 days and renew themselves (SPEC 6, N7). A device that trusts the root opens `https://[netting-host]/` and Hoard with no warnings. Headscale itself uses Let's Encrypt, so **joining the tailnet (guides 1 and 6) does not need this guide.**

## Works today / waits

| Part | Status |
| --- | --- |
| The CA root file | **Waits for Netting core**: core makes it at first-run setup (SPEC 7.1 step 8) |
| Anything that uses it | **Waits.** The 0.1.0 apps use plain HTTP on 3500, 3600 and 3700 (C4), so nothing needs the CA today |
| Windows trust by hand (below) | Ready for when the root exists. Later the **Agent installer** does it after you agree (N7) |
| iPad and Android trust (below) | Ready for when the root exists. Hoard pairing walks you through it (Hoard S0) |

## Prerequisites

- Netting core installed and through first-run setup, so the CA exists.
- The **public** root certificate, `[netting-ca.crt]`, copied from the host. Only the certificate leaves the host. The CA's private key stays in `/etc/netting/secrets/` and is never copied.
- Check the root's fingerprint on the host first, and compare it on each device: `openssl x509 -in [netting-ca.crt] -noout -fingerprint -sha256`.

Draft (not yet approved by Grant): give the root a name constraint, so it can only sign names under the tailnet and `*.ports.[netting-host]`. A trusted private root can otherwise vouch for any website. This is a question for the core run (N7).

## Steps

### Windows (`[pc-1]`, `[pc-2]`)

1. Copy `[netting-ca.crt]` to the PC.
2. For your user only, no admin needed, in PowerShell:
   ```
   certutil -user -addstore Root [netting-ca.crt]
   ```
   Windows asks to confirm the fingerprint. Compare it with the host's, then click **Yes**.
3. For every user on the PC instead (admin terminal): `certutil -addstore Root [netting-ca.crt]`.
4. Electron apps and Edge/Chrome use the Windows store. **Firefox** keeps its own store: Settings → Privacy & Security → Certificates → View Certificates → Authorities → Import.
5. **`[pc-2]` is a work laptop:** company policy may block or remove a user-added root (A). Ask IT if the check fails.

### iPad (`[ipad]`)

1. Send `[netting-ca.crt]` to the iPad with AirDrop or Files, or open it from Safari.
2. **Settings → Profile Downloaded → Install**, then enter the passcode.
3. **Settings → General → About → Certificate Trust Settings**: turn on full trust for the Netting root. Without this step the profile is installed but not trusted.

### Android (`[android-phone]`)

1. Copy `[netting-ca.crt]` to the phone (Downloads).
2. **Settings → Security & privacy → More security & privacy → Encryption & credentials → Install a certificate → CA certificate → Install anyway**, then pick the file. (A) Menu names as of Android 14/15.
3. Android shows "Network may be monitored". That's expected for a user CA.
4. Chrome trusts user CAs, so Hoard (a web app in Chrome) works. Most other Android apps don't trust user CAs (Android 7+), so only Chrome should be expected to work (A).

## Check

- Each device opens `https://[netting-host]/` with no certificate warning, and the padlock's certificate shows the Netting root as the issuer.
- Windows: `certutil -user -store Root` lists the root with the same SHA-256 fingerprint as the host.

## Undo

- **Windows:** `certutil -user -delstore Root "<root name or serial>"`, or `certutil -delstore Root ...` for the machine store. Firefox: delete it from its Authorities list.
- **iPad:** Settings → General → VPN & Device Management → the Netting profile → **Remove Profile**.
- **Android:** Encryption & credentials → **Trusted credentials → User** → the Netting root → **Remove**. Or **User credentials** on some versions (A).
- A device that no longer trusts the root just gets warnings again. Nothing else changes.
