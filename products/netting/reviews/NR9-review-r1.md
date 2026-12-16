# NR9 review, round 1 (Farengar, Team A, 2026-12-16)

Branch `netting/NR9-core-tls` vs `netting/run` (NR8 already squashed; diff via `...HEAD`). **Verdict: PASS.** No must-fix items. Nits below.

## Checked
- `pnpm vitest run`: 2135 passed, 16 todo, 0 failed (116 files). `pnpm -r run build`: all pass.
- Generated an EC P-256 and an RSA-2048 CA key (temp dir, nothing committed), built root and leaf with `createTlsManager`:
  - `openssl x509 -text -noout`: v3; serial 127-bit random, positive (first byte masked to 0x01-0x7f); `ecdsa-with-SHA256` for EC, `sha256WithRSAEncryption` for RSA (matches issuer key type).
  - Root: `CA:TRUE` critical, keyUsage critical keyCertSign+cRLSign (minimal DER BIT STRING), SKI, 3650 days, self-signed.
  - Leaf: `CA:FALSE` critical, keyUsage digitalSignature (keyEncipherment is coded for RSA subjects; the leaf key is always P-256, so it never appears), EKU serverAuth, SKI, AKI = root SKI, SAN `DNS:<host>, DNS:localhost, IP:<tailnet>, IP:127.0.0.1`, 90 days (+1 h backdate).
  - `openssl verify -CAfile root leaf` OK (also `-purpose sslserver` and `-x509_strict`) for both key types; the root verifies strict.
  - DER: length encoding (short/long), INTEGER sign padding, UTCTime/GeneralizedTime switch, OID encoding, IPv4/IPv6 SAN bytes all correct; `asn1parse` clean.
- Browser acceptance: SAN present (CN not relied on), serverAuth EKU, leaf 90 d (< 398 d), ECDSA/SHA-256, AKI/SKI present, root critical CA. Chrome, Edge and Safari should accept it once the root is trusted.
- CA key: only `readFileSync` from the credential path; buffer zeroed after parse; errors carry path and errno only; no write or log of key material. Leaf key is in memory only. Root public PEM written to `<dataDir>/tls/ca.crt` (0644, tmp + rename), reused only if CA flag, same public key and > 90 d left.
- Renewal: `renewIfDue` at <= 30 d, from `maintenance.run()` (injected clock) and an hourly unref'd timer; `setSecureContext` on all TLS listeners; tests cover it under a fake clock.
- Plain bind on non-loopback throws; tls bind without options throws; TLS handshake failures dropped (`tlsClientError`); 3800 stays plain loopback; `testHook` requires all binds loopback. `/ca.crt`: public, `application/x-pem-file`, `nosniff`, 404 without CA.
- postinst: tailnet name read from `tailscale status --json`, lower-cased, whitelist `is_host_name` (no newline, space, `=` or quote can pass), so no injection into `core.env`; the IP is already validated by `is_tailnet_ip`. `loadConfig` re-validates. `ExecStart` has `--tls-port 443`. Guide uses `https://` / `curl -sk`; ISSUES 61 text removed.
- Tests: ISSUES 70 changes are narrow (one regex widened; one new test). `nr4-guide` and NR8 test changes in the diff come from the NR8 merge (ISSUES 67-69), not NR9.

## Nits (non-blocking)
1. No file-mode check on `ca.key` (ticket text mentions mode checks). systemd LoadCredential gives 0400 root-owned, so low risk; a warning on group/other-readable mode would be cheap.
2. Leaf subject CN is the full host name; a name over 64 chars would breach the RFC 5280 CN limit (Chrome ignores CN; SAN carries the name). Could use a short CN.
3. If postinst finds no valid tailnet name, core.env has no hostname and `--tls-port 443` makes `run()` throw, so core (and 3800 for speech) does not start at all. Documented in the postinst message; consider whether loopback 3800 should still come up. Planner decision.
4. Root files are not given an explicit chmod if `<dataDir>/tls` already exists with other perms (mkdir mode only applies on create, and is subject to umask).
5. Builder's open questions (header/request timeouts on bind servers, (A) choices: CN `Netting private CA`, `<dataDir>/tls/ca.crt`, P-256 leaf, hourly timer, 1 h backdate) remain for the Planner; all look reasonable to me.
6. ISSUES 70 is still "Open"; resolve at squash.
