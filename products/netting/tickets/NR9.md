# NR9 — Core serves TLS from the Netting CA (Grant 2026-12-15)

**Level:** Must (before the Boxx install) · **Branch:** `netting/NR9-core-tls` · **Depends on:** NR1, NR2.

## Why
Core serves plain HTTP on its 443 binds, also on the tailnet address (ISSUES 61). SPEC C4: HTTPS with the private CA on the tailnet; plain HTTP only on loopback.

## Build (SPEC N7, C4; Planner A)
1. Core's private CA from `ca.key` (already created by postinst, LoadCredential): root valid 10 years, created once and stored under `/srv/netting` (public part only; the key stays in the credential); host certificate for `[netting-host]` (the tailnet name), the tailnet IP and `127.0.0.1`, valid 90 days, renewed automatically before 30 days remain (in memory reload, no restart).
2. The 443 binds (tailnet IP and 127.0.0.1) serve HTTPS with that certificate. The loopback-only 127.0.0.1:3800 bind stays plain HTTP for local services (NR2).
3. `GET /ca.crt` (public, no auth) serves the root for the Agent installer and phone profile.
4. No new dependency unless already in the lockfile (A: Node `crypto` + a small X.509 builder; if that is not feasible, the Coder reports and the Planner decides).
5. Guide: first-run and hub URLs back to `https://`; Step 12 expects one certificate warning until the PC trusts the CA; remove the plain-HTTP notes (ISSUES 61).

## Acceptance (Lydia writes these first)
- TLS handshake on the 443 binds with a certificate chaining to the root; SANs as above; 90-day validity; renewal swaps the certificate without dropping the listener.
- Plain HTTP on 443 refused; 127.0.0.1:3800 still plain HTTP and loopback only.
- `ca.key` never written to disk by core, never logged; root public cert served at `/ca.crt`.
- Speech (CoreLlm on 3800) and all existing suites stay green.

## Note for the Planner
SPEC line 181 puts the PC Agent on `127.0.0.1:3800`; core on the host now also binds `127.0.0.1:3800` (NR2). Fine unless an Agent ever runs on the host itself; flag if NR9 touches it.
