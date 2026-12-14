<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B11 test contract (Lydia)

Test: `products/burst/hooks/burst-hook.test.ts` (Vitest). Imports `startFake` from `../app/fake/server`.

**Coder: the app's Vitest config must include `../hooks/**/*.test.ts`, or run Vitest from `products/burst/` so this file is found.** The test needs only Node 22 and the B02 fake.

## Script
`products/burst/hooks/burst-hook.mjs`, run as `node burst-hook.mjs` with the Claude Code hook JSON on stdin; process cwd is NOT the project (test uses the OS temp dir), so the project dir is the payload's `cwd`.
- Env: `BURST_AGENT_URL` (base URL, no trailing slash needed), `BURST_TOKEN` (sent as `Authorization: Bearer <token>`).
- Opt-in: only if `<payload.cwd>/.burst-opt-in` exists (A). Otherwise post nothing, exit 0.
- `SessionStart` -> `POST {BURST_AGENT_URL}/api/run-events` with `{ runId: session_id, seq, ts (ISO), type: "started", payload }`; `Stop` -> `type: "ended"`, a larger `seq` than started for the same session.
- Idempotent: the same payload twice sends the same `(runId, seq)` (seq is derived from the event, not a counter or the clock), so the second is `applied: false`.
- `payload.status` is `"running"` on started, `"succeeded"` on ended (the fake already applies `payload.status`; if the fake only reacts to `type: "status"`, the Coder extends the fake so `started`/`ended` set the status and create the run when the id is unknown). Test checks `GET /api/runs/<session_id>` -> `running` after Start, `succeeded` after Stop.
- Never fails the session: exit 0 on any error, logs to stderr, gives up on an unreachable server well within 5 s (request timeout <= 3 s).
