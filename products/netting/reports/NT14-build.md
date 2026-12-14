# NT14 build report (Hrongar)

**Result:** `pnpm test` 37 files / 696 tests green (install 70/70); `pnpm build` green. Lydia's tests unchanged. Local `dpkg-deb --info` accepts the host package.

**Built (under `install/`):** host Debian layout (`control`, `postinst`, `prerm`, `conffiles`); systemd units `netting-core`, `netting-speech`, `radicale` and the Headscale override; Headscale config template (`[headscale-url]`, `[lan-ip]`, embedded DERP, STUN 3478) and ACL (`tag:host`, `tag:pc`, `tag:phone`); fail2ban jail + two filters; Agent Linux `.deb` layout with a per-user unit; `src/build-deb.ts` (`buildDeb`, `buildAgentDeb`: pure Node ar + ustar + gzip, reproducible mtime); Windows offline installer spec (resedit, no Wine); `GUIDE.md` (SPEC §7 condensed). Core: `core/src/firstRun.ts` + `firstRun` option in `server.ts` (D5 `/setup`, socket loopback only, headers ignored).

**Assumptions:** `ISSUES.md` #16. Not tested: real systemd, VM install and reboot (NA1), Windows installer (NA16).
