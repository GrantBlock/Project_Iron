<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B11 review, round 1 (Farengar)

**Verdict: PASS**

Checked `origin/burst/B02-contract...HEAD` for `products/burst` on `burst/B11-hook`. `pnpm test` (9 files, 67 tests; hook tests 2 files, 7 tests), `pnpm lint` (including the new hooks pass) and `pnpm build` pass. e2e not run.

## Must-fix
None.

## Rule checks
- Lane: all changes under `products/burst/`. Fake, eslint, vitest and package.json edits are small and tied to the ticket (the contract asked for them).
- Lydia's `hooks/burst-hook.test.ts` unchanged since 56c8662 (no later commit touches it).
- Ticket and SPEC O3: SessionStart and Stop map to started/ended; opt-in only via `<cwd>/.burst-opt-in`; same payload twice is the same (runId, seq), so the fake answers `applied: false`; server down, bad JSON or missing URL exit 0.
- Never blocks: 2.5 s request timeout, 4 s hard stop, exit code always 0, errors to stderr only.
- Secrets: token read only from `BURST_TOKEN`, never logged; README uses `[netting-agent-url]` and `[path-to-repo]` placeholders, no real host or token.
- Path and injection: `cwd` is only used in `existsSync(join(cwd, ".burst-opt-in"))` and `basename`; no shell, no exec. `session_id` goes into JSON only.
- SPDX headers present on all new files.

## Nits
1. `burst-hook.mjs:~60`: the bearer token is sent to whatever `BURST_AGENT_URL` is, including plain `http://`. Consider noting in the README that it should be https (or localhost for the fake).
2. `burst-hook.mjs:~54`: opt-in checks only the payload's `cwd`. Claude Code can report a subfolder as `cwd`, so a session started below the project root would silently not post. Consider walking up to the git root, or state the limit in the README.
3. `burst-hook.mjs` MAP: Claude Code's `Stop` fires at the end of every turn, so a long session reports `ended/succeeded` after the first turn, and later Stops are no-ops (seq 2). This is marked (A) in code; worth a line in the README and a question to Grant.
4. `fake/server.ts` `runFromHookEvent`: a hook run is created as `claude-pc-1` / `pc-1`, hardcoded. Fine for a fake; keep it out of the real Netting Agent.
5. `burst-hook.mjs`: a relative `cwd` resolves against the process cwd. Claude Code sends absolute paths, so harmless.
6. `package.json` lint script uses `cd ..` in a shell chain; works with pnpm on POSIX and Windows cmd, but is a little fragile.
