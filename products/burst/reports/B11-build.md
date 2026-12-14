<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B11 build report (Hrongar, Burst Run 1)

Branch `burst/B11-hook` (B01 + B02 merged; Lydia's `hooks/burst-hook.test.ts` and `CONTRACT-B11.md` unchanged).

## What was built
- `hooks/burst-hook.mjs` (Node 22, no deps): reads the Claude Code hook JSON on stdin; only when `<payload.cwd>/.burst-opt-in` exists (A) it maps `SessionStart` -> `started` (seq 1, `payload.status: "running"`) and `Stop` -> `ended` (seq 2, `"succeeded"`), `runId` = `session_id`, `ts` ISO UTC whole seconds, payload also carries `hookEvent`, `project` (folder name only) and `source` (SessionStart). Posts to `${BURST_AGENT_URL}/api/run-events` with `Authorization: Bearer ${BURST_TOKEN}`. Always exits 0; errors to stderr; request timeout 2.5 s, whole-script stop 4 s. Exports `toRunEvent` / `optedIn` for unit tests; runs `main` only when executed as a script.
- Fake (`app/fake/server.ts`, run-events handling only): `started`/`ended` with `payload.status` set the run status like `status` events (forward-only in seq) and stamp `startedAt` / `endedAt`; a `started`/`ended` for an unknown runId creates a run (agent `claude-pc-1`, kind claude-code, device `pc-1`, trigger `manual`, `sessionRef` = runId) (A). Other types for unknown runs stay 404. `/api/occurrences` untouched (B03).
- `hooks/README.md`: mapping table, opt-in rule, env, example `settings.json` hooks snippet (`[netting-agent-url]`, `[path-to-repo]`, no token), try-it against the fake.
- Config: Vitest includes `../hooks/**/*.test.ts` and `server.fs.allow: [".."]` (needed for files outside the app folder); `pnpm lint` also lints `hooks/` (`eslint . && cd .. && eslint -c app/eslint.config.js hooks`), with Node globals for `hooks/**/*.mjs`. tsconfig unchanged (the hooks folder has no vitest types in reach; Vitest transpiles the tests).
- Coder tests: `app/fake/b11-fake.test.ts` (3, fake create/status/404/reset), `hooks/burst-hook-map.test.ts` (2, mapping).

## Commands and results
| Command | Result |
| --- | --- |
| `pnpm test` | 9 files, 67 tests passed (Lydia B11: 5; Lydia B02: 44; Lydia B01: 6; Coder: 5 new + 7 earlier) |
| `pnpm lint` | 0 problems (app and hooks) |
| `pnpm build` | ok |
| manual | `pnpm fake` + hook by hand: run `demo-1` created `running`; server down exit 0; garbage stdin exit 0 with stderr line |

## Assumptions (A)
- Opt-in file `.burst-opt-in` in the payload's cwd (ticket's A).
- Fixed seq per event type: a session's later `Stop`s (Claude Code fires Stop after each reply) and a resumed `SessionStart` reuse seq 2 / 1, so the run shows the first end only. Proposed later: seq from the transcript length.
- Unknown session in the fake -> run on the fixture's `claude-pc-1` agent / `pc-1`; the real Netting core would decide agent and device from the hook's machine.
- Every Stop maps to `succeeded` (Claude Code gives no failure signal in Stop).

## ISSUES rows
None added (all Lydia's tests pass as written).

## Questions for Grant
1. Keep one ended event per session (first Stop), or track every Stop (needs a non-fixed seq)?
2. Should the real core create runs for unknown Claude Code sessions (as the fake now does), and on which agent?
