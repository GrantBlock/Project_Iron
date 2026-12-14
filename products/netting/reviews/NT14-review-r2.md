# NT14 review r2 (Farengar)

SPDX-License-Identifier: AGPL-3.0-only

Branch `netting/NT14-install`, head `4ffa557`. `pnpm install && pnpm test && pnpm build`: 40 files / 742 tests green, build green.

**Verdict: PASS.** The r1 blocking item is fixed. Two non-blocking notes below.

## r1 blocking item (bootstrap deadlock): fixed
- postinst runs as root and generates `ca.key`, `session-signing.key`, `headscale-noise.key`, `headscale-derp.key` and an empty `headscale-api.key` in `/etc/netting/secrets` (root:root 0700 dir). Each is guarded by `[ -f ... ] ||`, written under `umask 077` to a `.tmp` and moved, then `chown root:root` and `chmod 0600`. Existing keys are never overwritten. So `LoadCredential=` finds all three core files before core first starts. `nodejs (>= 22)` is in Depends, which the generator needs.
- `netting-headscale-key.service`: oneshot, `After=headscale.service`, `Before=netting-core.service`, core has `Wants=`/`After=`. The script waits up to 60 s for Headscale, skips a non-empty key, writes the key through a 0600 `.tmp` and `mv`. It stays root-only. A failed oneshot does not block core (Wants, not Requires), which is right.
- First-run only without `/var/lib/netting/setup-done`: `netting-core-start` appends `--first-run` only while the marker is absent; the key oneshot has `ConditionPathExists=!` the same marker. `StateDirectory=netting` plus `ProtectSystem=strict` leaves `/var/lib/netting` writable to core for the marker.
- `/setup` latch: `createFirstRun` returns 404 once the marker exists or `complete()` ran (even for loopback), and a marker present at boot keeps it 404. `complete()` is idempotent (`wx`, EEXIST ignored). `server.ts` exposes `completeSetup`. Tests cover all four cases. Loopback check is still socket-only.
- GUIDE steps 4-9 now match: install packages, configure and start Headscale, create the API key, join the tailnet, `dpkg-reconfigure` to write `core.env`, then `/setup`. Step 4 now says how keys are generated, closing the r1 guide point.

## r1 nits
Done: fail2ban `ignoreip` has `100.64.0.0/10` in both jails and the guide says how to add the LAN subnet; prerm stops and disables radicale; the guide documents that data, user and secrets survive purge; `core.env` hygiene test added; first-run latch added with tests.
Open (non-blocking, carry to NT16): systemd hardening (`RestrictAddressFamilies`, `PrivateDevices`, `ProtectKernel*`, `SystemCallFilter`) is still absent; `tagOwners` empty `group:admin` (ISSUES #16) needs a check on the installed Headscale.

## Non-blocking notes
1. **GUIDE step 6 rotation is wrong after setup.** It says to empty the file and "start the unit again", but the unit has `ConditionPathExists=!/var/lib/netting/setup-done`, so after setup it is skipped. Say to run `/usr/lib/netting/netting-headscale-key` as root directly (it is idempotent and refuses a non-empty file), then restart core. The key expires after 365 d, so this matters within a year.
2. The wizard (NT15) must call `completeSetup` and ISSUES #16 still applies: the .deb ships no core binary or `--bind`/`--data-dir` flags, so NA1 cannot pass until NT15/NT16 add them. `NETTING_TAILNET_IP` must also be present before `--bind ${...}` is valid; `ExecStartPre` already refuses empty.

Agents never merge; this is ready for Grant's merge decision into `development`.
