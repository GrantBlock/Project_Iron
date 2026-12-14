# NT14 build report (Hrongar)

**Result:** `pnpm test` 37 files / 696 tests green (install 70/70); `pnpm build` green. Lydia's tests unchanged. Local `dpkg-deb --info` accepts the host package.

**Built (under `install/`):** host Debian layout (`control`, `postinst`, `prerm`, `conffiles`); systemd units `netting-core`, `netting-speech`, `radicale` and the Headscale override; Headscale config template (`[headscale-url]`, `[lan-ip]`, embedded DERP, STUN 3478) and ACL (`tag:host`, `tag:pc`, `tag:phone`); fail2ban jail + two filters; Agent Linux `.deb` layout with a per-user unit; `src/build-deb.ts` (`buildDeb`, `buildAgentDeb`: pure Node ar + ustar + gzip, reproducible mtime); Windows offline installer spec (resedit, no Wine); `GUIDE.md` (SPEC §7 condensed). Core: `core/src/firstRun.ts` + `firstRun` option in `server.ts` (D5 `/setup`, socket loopback only, headers ignored).

**Assumptions:** `ISSUES.md` #19. Not tested: real systemd, VM install and reboot (NA1), Windows installer (NA16).

## r2 (review r1 CHANGES, B1 bootstrap deadlock)
- postinst (root, `umask 077`) generates missing `ca.key`, `session-signing.key`, Headscale noise and DERP keys and an empty `headscale-api.key` in `/etc/netting/secrets` (0600 root; each `[ -f ] ||` guarded; written via `.tmp` + `mv`; no `openssl`, uses `node:crypto`).
- `netting-headscale-key.service` oneshot (`After=headscale`, `Before=netting-core`, `ConditionPathExists=!/var/lib/netting/setup-done`) runs `usr/lib/netting/netting-headscale-key` (`headscale apikeys create`, waits up to 60 s, never overwrites a non-empty key). Core `Wants=`/`After=` it.
- First-run latch: `netting-core-start` wrapper adds `--first-run` only while the marker is absent; core `StateDirectory=netting`. Core: `setupMarkerPath` option and `core.completeSetup()` in `core/src/firstRun.ts`; `/setup` 404 once the marker exists (also at boot).
- Nits: `ignoreip` adds `100.64.0.0/10`; prerm stops Radicale and the oneshot; GUIDE steps 4-8 rewritten with the concrete key flow and purge note. ISSUES #20.
