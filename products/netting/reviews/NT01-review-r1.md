# NT01 review r1 (Farengar)

**Verdict: PASS**

Branch `netting/NT01-scaffold` at e9b9dfb against `netting/run`. Run in a clean worktree: `pnpm install`, `pnpm test` (6 files, 12 tests passed), `pnpm build` (core, agent, app tsc and vite build all clean).

## Checks
- **Contract:** `createCore`, `createAgent`, `openDb`, `/api/v1/health`, `/api/v1/agent/status`, `/__netting/state`, `App` with `netting-shell` and `createMainWindowOptions().title` all match TEST-CONTRACT.md.
- **Bind:** core defaults to 127.0.0.1. The Agent hard-codes 127.0.0.1 and has no host option.
- **Test hook:** the route is registered only when `testHook === true`, otherwise 404. Tests cover true, false and the default.
- **SQLite:** `node:sqlite` is wrapped in `db.ts`. `meta.schema_version` is created idempotently. `*.db` files are gitignored.
- **SPDX:** every `.ts`/`.tsx` under core and app is AGPL-3.0-only, and under agent is Apache-2.0. A test enforces this, and package.json `license` fields match.
- **Secrets and hosts:** none found. No real hosts, IPs or keys. The Electron module loads lazily with contextIsolation and sandbox on and nodeIntegration off.
- **Lane and tests:** Hrongar's commit touches no test files, so Lydia's tests are unchanged. The tests assert the acceptance (status codes, shapes, DB file and row, 127.0.0.1 prefix, 404 by default).

## Blocking
None.

## Nits (for later tickets)
1. PLAN.md Planner line says the hook is on only when `NETTING_TEST_HOOK=1` and bound to loopback. Core takes only the `testHook` option and nothing reads the env var. Nothing enforces loopback when `testHook` is true and `host` is not loopback. Wire both in the entrypoint (NT02 or later), and refuse or warn on hook plus non-loopback host.
2. Core has no non-loopback guard or documented opt-in for `host`. Fine for now since the default is safe.
3. `zod` is an unused dependency in core and agent. This is acceptable as planned for later tickets.
4. The agent test uses an unreachable port, so it never asserts `core: "reachable"`. The contract allows this, but add a reachable case when core and the Agent are wired.
5. `/__netting/state` returns `dataDir`, an absolute path. Harmless behind the hook, but trim it if the hook ever ships in a release build.
6. Lockfile, tsconfig.base and the `.gitignore` are fine. The Experimental SQLite warning is expected on Node 22.
