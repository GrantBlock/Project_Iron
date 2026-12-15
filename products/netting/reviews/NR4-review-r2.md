# NR4 review, round 2

Farengar (Reviewer, Team A), 2026-12-15. Branch `netting/NR4-install-guide`, commits 266d67c2, 19c6ac46, bcf452f3.

**Verdict: CHANGES** (1 must-fix, a two-line edit). Everything else from round 1 is resolved. Tests: `pnpm vitest run` 105 files passed, 1 skipped, 1891 passed, 16 todo. `pnpm -r run build` green.

## Round 1 must-fix, checked

1. Tagged key (Step 9): resolved. `headscale preauthkeys create --user <user-id> --tags tag:host --expiration 1h` is right for the shipped config (`dns.base_domain`, `policy.mode: file`, `derp.server` schema is 0.23 and later). The user argument is the numeric ID on 0.26 and later and the name on 0.23 to 0.25, as the guide says. `tailscale up` carries no `--advertise-tags`. The Check expects `tag:host`.
2. fail2ban (Step 8.3, 10, 14): resolved. Both jails use `logpath = /var/log/headscale/headscale.log`; an empty file made before the package lets fail2ban start. The guide says plainly that the jails see no events and ban nothing until NR5. ISSUES 58 is open for NR5.
3. Node 22 and the package (Step 8.1, 8.2, 8.4): resolved. NodeSource keyring at `/etc/apt/keyrings/nodesource.gpg` and `node_22.x nodistro main` match NodeSource's documented method. Clone, `pnpm install --frozen-lockfile`, `buildDeb` command (I ran it: writes `netting-host_0.1.0-1_amd64.deb`), `scp`, `apt install ./netting-host_<version>_amd64.deb`. The GitHub URL resolves to this repo (case-insensitive).
4. Cloudflare token (Step 7.5): resolved. Zone DNS Edit plus Zone Zone Read, one zone.
5. First-run (Step 12): resolved. `ssh -L 8443:127.0.0.1:443`, then `http://localhost:8443/setup`. Core binds `127.0.0.1:443` (unit `--bind`), is plain HTTP (ISSUES 59), and the host guard strips the port, so `localhost` is allowed. The no-reverse-proxy line is in 12.2.

## Tests (ISSUES 57, 61)

Narrow, as claimed. `hygiene.test.ts`: one skip line, only `letsencrypt.org`, `deb.nodesource.com`, `github.com`, only when the file path ends `install/GUIDE.md`; every other domain and file still fails. `nr4-guide.test.ts`: `deb.nodesource.com` added to VENDOR_HOSTS, and RFC 5737 literals now forbidden (stricter). No assertion weakened.

## Must-fix

1. **The two host `curl` checks in Step 12 use the wrong port.** Core listens on 443, not 80. `curl -s http://127.0.0.1/setup` (Step 12.1) fails with connection refused, so `grep -c` prints `0`, not "above 0". The Check `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/setup` prints `000`, not `404`, so it cannot tell "setup is gone" from "core is down". Use `http://127.0.0.1:443/setup` in both places.

## Nits

- Step 8.4 asks for Headscale's `.deb` "from its GitHub releases page" with no address, which is fine for the hygiene test, but name the version the config was written for (0.23 or later) so the `--user` note and the config fields line up.
