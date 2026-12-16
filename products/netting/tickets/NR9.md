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

## Names the tests assume (Lydia, 2026-12-16; the Coder matches these or asks the Planner)
Tests: `core/test/nr9.test.ts`, `install/test/nr9-guide.test.ts`.
- `CoreOptions.tls?: { caKeyPath: string; hostName: string; tailnetIp?: string }`. Core reads the PEM (PKCS8, EC P-256 or RSA) from `caKeyPath` at `listenBinds`; unreadable file means a thrown error naming `ca.key`. Never write or log the key. Leaf SANs: DNS `hostName`, IP `tailnetIp`, IP `127.0.0.1`. `hostName` is also accepted by the Host guard.
- `Core.listenBinds(binds: Array<{ host: string; port: number; tls?: boolean }>): Promise<Array<{ host; port; tls; url }>>`. `tls: true` serves HTTPS with the current leaf; `tls` absent serves plain HTTP and only on loopback (non-loopback plain bind throws `plain|loopback|tls`); a tls bind without `CoreOptions.tls` throws. `listen()` keeps its current plain behaviour (existing suites). All binds feed the one Fastify instance.
- Root: self-signed CA, 10 years (3650 to 3660 days), `basicConstraints CA:true`, signed with the `ca.key` from the injected clock, public cert stored as PEM under the data dir (any path; (A) `<dataDir>/tls/ca.crt`), reused on restart when it matches the key. Leaf: 90 days, `CA:false`, signed by the root. In memory; renewed when 30 days or fewer remain, checked in `core.maintenance.run()` (injected clock) and by a timer; renewal swaps the secure context (`server.setSecureContext`), listener stays up. Restart issues a fresh leaf when the old one is past the renewal window.
- `GET /ca.crt` (no auth, any bind): root PEM, `content-type: application/x-pem-file`, `x-content-type-options: nosniff`.
- `parseArgs`: new repeatable `--tls-port <n>`; every `--bind` whose port is listed gets `tls: true` in `ParsedArgs.binds` (others have no `tls` key; existing NR1 tests unchanged). `run()` uses `listenBinds`.
- `loadConfig`: `NETTING_TLS_HOSTNAME` (with `NETTING_TAILNET_IP`, and `NETTING_CA_KEY_PATH` or `$CREDENTIALS_DIRECTORY/ca.key`) gives `cfg.tls = { caKeyPath, hostName, tailnetIp }`; no hostname means no `tls`; hostname without any key path throws.
- Unit: `ExecStart` adds `--tls-port 443` (still `--bind 127.0.0.1:443 --bind ${NETTING_TAILNET_IP}:443 --bind 127.0.0.1:3800`, so NR1 tests stay green). The host name comes from `core.env` (`NETTING_TLS_HOSTNAME`; Coder: postinst writes it, Planner confirms the source).
- Guide: Step 12 and its check use `https://`, one certificate warning until the CA is trusted, `curl -k` on the host; no `ISSUES 61` text.

## Test changes (Lydia, Planner-approved by Irileth 2026-12-16; ISSUES 70)
- `install/test/nr1.test.ts`: the tailscale stub check also allows `tailscale status --json` (TLS host name source).
- `core/test/nr9.test.ts`: new test, leaf SANs also include DNS `localhost`. Coder: add `localhost` to the leaf SANs.
