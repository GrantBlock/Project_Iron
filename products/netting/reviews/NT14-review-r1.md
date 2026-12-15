# NT14 review r1 (Farengar)

SPDX-License-Identifier: AGPL-3.0-only

Branch `netting/NT14-install`, head `0f6fafe`. `pnpm install && pnpm test && pnpm build`: 37 files / 696 tests green, build green.

**Verdict: CHANGES (1 blocking).**

## Blocking
1. **Host bootstrap is a deadlock (NA1, SPEC 7.1 steps 7-8).** `netting-core.service` has `LoadCredential=` for `ca.key`, `session-signing.key` and `headscale-api.key`, and systemd fails the unit when a credential file is missing (A: check on 24.04). postinst writes no key (by contract), and the first-run page, which creates the CA and secrets, runs inside core. So core cannot start before first-run, and first-run cannot run before core starts. Two more breaks in the same chain:
   - `/etc/netting/secrets` is `root:root 0700`, so core (user `netting`) cannot write the keys it generates.
   - `ExecStart` never enables first-run (`createCore({ firstRun })` is off by default and nothing sets it).
   Fix, either way: (a) a defined first-run mode, such as a `netting-core` drop-in or `--first-run` flag with no credentials, which the wizard ends by writing the keys through a root helper or a group-writable staging path and restarting core; or (b) the guide has the admin create the three keys at 0600 in step 6, and postinst or the guide enables `--first-run` until the wizard marks completion. Record the choice in ISSUES.md and make GUIDE step 6-7 match. GUIDE step 4 also says "put Headscale's private keys in secrets" without saying how to generate them (Headscale writes its own noise and DERP keys when the path is empty; say which flow).

## Gap: .deb lacks core/speech binaries and `--bind`/`--data-dir` flags
Follow-up to **NT15/NT16**, not blocking NT14. ISSUES #16 already records it as (A). The units are correct against the contract (exactly two `--bind` values, no wildcard) and the .deb is a layout/units package by design. Conditions: NT16 must list "bundles and flags present" as a precondition of the NA1 host check in `TESTER-NOTES.md`, and NT15's bind-address test must cover the real entrypoint flags. NA1 cannot pass until then.

## Checked, fine
- postinst/prerm: `#!/bin/sh`, `set -e`, no `rm -rf`, no variable expansions in destructive commands. User creation is guarded by `getent`; `install -d` is idempotent; service restarts are `|| true`, so a missing `core.env` leaves core stopped with no fallback bind (`ExecStartPre` refuses an empty IP). prerm stops only on `remove|deconfigure`, so upgrades keep services running. No `purge` handling: data, user and secrets survive purge, which is the safe choice (document it).
- systemd: `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `ReadWritePaths=/srv/netting`, `CapabilityBoundingSet=CAP_NET_BIND_SERVICE`. Secrets by `LoadCredential` only. No wildcard bind in core, speech (127.0.0.1:3810) or Radicale (127.0.0.1:5232). Headscale gRPC and metrics are loopback. The only `0.0.0.0` is STUN 3478, as SPEC 7.1 step 5 says.
- ACL matches SPEC 6: phone to `tag:host:443` only; PC to `tag:host:443` (the VNC rule is core's); host to `tag:pc:*`; nothing to phones; no `*` source.
- Headscale template: placeholders only (`[headscale-url]`, `[lan-ip]`, `[tailnet-domain]`), embedded DERP and STUN, no key material, `grpc_allow_insecure: false`.
- fail2ban: both regexes are anchored and linear, with a single `.*`, so no catastrophic backtracking. The Headscale filter matches only `WRN auth failed:` lines. The greedy `.*remote_addr=<HOST>:\d+\s*$` takes the final field, which limits log-injection into a victim IP. `ignoreip` has loopback.
- `/setup`: `isLoopbackPeer` uses `req.socket.remoteAddress` only, never `X-Forwarded-For`, `X-Real-IP` or Host; non-loopback and non-GET get 404; the route is not registered unless `firstRun === true`; `cache-control: no-store`.
- Windows spec: resedit, no Wine, offline, consent before the CA, Credential Manager, full uninstall. Per-user install (`asInvoker`). Agent `postinst` never trusts the CA.
- GUIDE.md: placeholders only; matches SPEC 7 and the ACL; the Windows note matches `TESTER-NOTES.md`.

## Non-blocking follow-ups
- **First-run latch.** The page is static and nothing records completion, so once `firstRun` is on `/setup` stays served (loopback only). The wizard (NT15 or later) must latch off after the admin user exists and every mutating step must refuse after completion. Add a test then.
- fail2ban `ignoreip` lacks the LAN and tailnet ranges (`100.64.0.0/10`, the router subnet), so a mistyped client could ban the router or a LAN PC. The TLS-flood filter is untested and Draft (flagged correctly).
- Add `RestrictAddressFamilies`, `PrivateDevices`, `ProtectKernel*` and `SystemCallFilter` to core, speech and Radicale. Speech is a placeholder.
- prerm does not stop `radicale`; postinst enables it. Say so in the guide or stop it on remove.
- `tagOwners` uses an empty `group:admin`. ISSUES #16 records it; confirm tags can be set via preauth keys on the installed Headscale.
- `core.env` is 0644 and holds only the tailnet IP, which is fine. Keep secrets out of it (add a hygiene test).
