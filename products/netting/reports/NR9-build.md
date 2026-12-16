# NR9 build report (Hrongar, Team A, 2026-12-16)

Branch `netting/NR9-core-tls` (NR8 `netting/NR8-first-admin` merged in; no conflicts). Contract: tickets/NR9.md ("Names the tests assume"), SPEC N7/C4, ISSUES 61. No test edits. No new dependency.

## What changed
- `core/src/tls/x509.ts` (new): a small DER builder for X.509 v3 (root and leaf) on Node `crypto` only. EC (ecdsa-with-SHA256) or RSA (sha256WithRSA) issuer keys. Root: basicConstraints CA:true (critical), keyUsage keyCertSign+cRLSign, SKI. Leaf: CA:false, keyUsage digitalSignature, EKU serverAuth, SAN, SKI/AKI.
- `core/src/tls/ca.ts` (new): reads `ca.key` (PKCS8 PEM, EC or RSA) at `listenBinds`; unreadable or invalid key throws naming `ca.key` (path and errno only, never the content). Root (A) CN `Netting private CA`, 3650 days, stored as public PEM at (A) `<dataDir>/tls/ca.crt` (0644) and reused while it carries this key's public part and outlives a leaf. Leaf: fresh P-256 key in memory, SANs DNS `hostName`, IP `tailnetIp`, IP `127.0.0.1`, 90 days (notBefore backdated 1 h, A), renewed when 30 days or fewer remain.
- `core/src/server.ts`: `CoreOptions.tls`; `Core.listenBinds([{host,port,tls?}])`: tls binds are `tls.Server`s, plain binds `net.Server`s, both hand sockets to the one Fastify server. Plain non-loopback bind throws; tls bind without `tls` options throws. Renewal from `maintenance.run()` and an hourly timer (A) swaps the context with `setSecureContext` (listener and open connections stay). `GET /ca.crt` public, `application/x-pem-file`, `nosniff`; 404 without a CA. `hostName` added to the Host guard. `listen()` unchanged.
- `core/src/main.ts`: `--tls-port <n>` (repeatable, 1-65535) marks matching `--bind`s `tls: true`. `loadConfig`: `NETTING_TLS_HOSTNAME` (validated, trailing dot removed) + `NETTING_TAILNET_IP` + `NETTING_CA_KEY_PATH` or `$CREDENTIALS_DIRECTORY/ca.key` give `cfg.tls`; hostname without a key path throws. `run()` uses `listenBinds`; `--tls-port` without `NETTING_TLS_HOSTNAME` fails with a clear message.
- `install/host/systemd/netting-core.service`: `ExecStart` adds `--tls-port 443`; binds unchanged; 127.0.0.1:3800 stays plain (speech `NETTING_CORE_URL=http://127.0.0.1:3800` unchanged).
- `install/host/debian/postinst` (Planner A): writes `NETTING_TLS_HOSTNAME=` from `tailscale status --json` `.Self.DNSName` (parsed with python3, lower-cased, trailing dot removed, checked by `is_host_name`) under `NETTING_TAILNET_IP=`. No valid name: IP only, plus a message.
- `install/GUIDE.md`: Step 10 describes the hostname line, the certificate and `/ca.crt`, and adds an HTTPS health check. Step 12 uses `https://localhost:8443/setup` (one certificate warning until the PC trusts the CA, download from `/ca.crt`), `curl -sk https://127.0.0.1/...` on the host; plain-HTTP / ISSUES 61 notes removed.

## Results
- `pnpm vitest run`: 2133 passed, 16 todo, 1 failed (below). `core/test/nr9.test.ts` 19/19, `install/test/nr9-guide.test.ts` 7/7.
- `pnpm -r run build`: all packages pass.
- Speech pytest: 359 passed.
- NR8 `/setup`, `/setup/admin`, `/setup/admin/code`, `/setup/complete` checked by hand over a loopback TLS bind: 200/201/201/200, then `/setup` 404.

## Wrong test (for Lydia / the Planner; not edited)
1. `install/test/nr1.test.ts:432` ("tailscale stub was asked for IPv4 only") requires every tailscale call to be `tailscale ip -4`. The Planner's (A) source for `NETTING_TLS_HOSTNAME` is `tailscale status --json`, so this test fails. Fix: also allow `^tailscale status --json$`. If the Planner prefers another source, only the postinst block changes.

## Questions for the Planner
- The leaf has no `DNS:localhost`, so `https://localhost:8443/setup` through the SSH tunnel warns even after the PC trusts the CA. Add `localhost` to the SANs? Draft (not yet approved by Grant).
- Sockets reach Fastify through `emit("connection")`, so Node's `headersTimeout`/`requestTimeout` checks (which only run on a listening server) do not apply to the 443 binds. This was already the case for the extra NR1 binds. Add an idle/headers timeout on the bind servers? Draft (not yet approved by Grant).
- (A) choices to confirm: root CN `Netting private CA`; root file `<dataDir>/tls/ca.crt`; leaf key P-256; hourly renewal timer; 1 h notBefore backdate.

## r1b
- `core/src/tls/ca.ts`: leaf SANs now include `DNS:localhost` alongside the host name (ISSUES 70). No test edits.
- `pnpm vitest run`: 2135 passed, 16 todo, 0 failed.
- `pnpm -r run build`: all packages pass.

## Retest (Lydia, 2026-12-16, `netting/NR9-core-tls` r1b)
- `pnpm vitest run` x2: 2135 passed, 16 todo, 0 failed each (116 files). `pnpm -r run build`: all pass. Speech pytest: 359 passed.
- ISSUES 70 marked Resolved (nr1 test allows `tailscale status --json`; leaf SAN `localhost` test passes).
- Review r1 PASS with nits; follow-ups NR9-a to NR9-d and the Boxx host check are in `TESTER-NOTES.md` (Run 2b NR9 host check).
- Verdict: PASS (cloud). Host checks open.
