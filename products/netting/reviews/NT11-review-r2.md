# NT11 review r2 (Farengar, Reviewer Team A)

Branch `netting/NT11-remote`, head 654e67cb. `pnpm install && pnpm test`: 72 files passed, 1183 tests passed, 16 todo, 0 failed. `pnpm build` clean.

**Verdict: PASS.** B1, B2 and B3 are closed; the vncPassword-once flow holds.

## Blockers re-probed

- **B1 closed.** `core/src/remote/targets.ts` accepts only IP literals in 100.64.0.0/10 or fd7a:115c:a1e0::/48 (`isIP` first, so hostnames, `10.x`, `127.0.0.1`, `169.254.169.254` fail). Used in `acceptableTarget` (bridge, via `deps.targetAllowed`) and in `targetHost()` in `ports.ts`, the only caller of `resolveHost` (both `check`/proxy and probe, lines 149 and 263). `testAllowTargets` is passed on only when `testHook === true` (`remote/index.ts`), and `server.ts` refuses `testHook` on a non-loopback bind. `r2.test.ts` covers 10.x, 127.0.0.1, 169.254.x and hostnames in strict mode (no allow-list), nothing connected.
- **B2 closed.** `processVnc` rejects with no password (under 8 chars) or a wildcard bind, spawns nothing (fail closed). Password goes on stdin only (x11vnc `-passwdfile /dev/stdin`, wayvnc `--config=/dev/stdin`, winvnc `-password-stdin`), never argv, no temp file. Lowest free port is reused; a failed or exited server frees its port. `createVnc` returns `vnc-failed` if the adapter cannot start. `vnc-r2.test.ts` covers all 3 kinds. Caveat (A): the real flags for wayvnc and winvnc are unverified on real binaries (the code says so); needs a manual check on hardware.
- **B3 closed.** `hostOnlyCookies` strips every `Domain` attribute and drops any upstream `netting_port` cookie. The response goes through it. Tests also check core's cookie and `Authorization` are not forwarded while others are.
- **vncPassword once.** Returned only in the 201 of `POST /remote/sessions` (also adds `wsPath`, N1 closed). Not in GET list, GET by id, events, logs, dataDir or DB (tests in `session.test.ts` and `r2.test.ts`); a failed session returns none.

## Planner-approved test changes (ISSUES 31, 35)

- ISSUES 35: `session.test.ts` line 34 replaced by "vncPassword equals the Agent password, returned in POST only" plus a loop proving it is absent from GET, by-id, events and logs. Intent kept and strengthened.
- ISSUES 31 (NT08 `crud.test.ts`): the append-only PUT now expects 409 `append_only`, and still asserts the version stays 1. Intent kept; nothing weakened.

## Remaining (non-blocking, from r1)

N2 (how noVNC receives the password client-side: the client now has it, so the app can answer RFB auth; Planner to confirm), N3 ticket in query string, N4 no concurrent-session cap, N5 hop-by-hop headers, N6 no re-check of the user's role on an existing cookie, N7 `servername` with an IP literal, N9 stale sessions never pruned. None are security regressions for this ticket.

Questions for Grant: none.
