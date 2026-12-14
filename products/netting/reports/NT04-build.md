# NT04 build — Device registry (Hrongar)

**Result:** 25/25 NT04 tests pass (3 runs, no flakes); full suite 601/601; `pnpm build` green. No test files edited.

## What was built
- `core/src/adapters/headscale.ts`: `HeadscaleAdapter.listNodes()` (optional, so NT03 fakes still fit); default fake returns `[]`.
- `core/src/devices/registry.ts`: `GET /nodes`, `GET /nodes/{id}` (Headscale presence OR open link; tags from Headscale; path, agentVersion, capabilities, last `report` from heartbeats), `GET /nodes/{id}/reports?from&to` (7-day retention, pruned on heartbeat), roots `GET`/`PUT` (owner or admin), `fs/list` and `fs/file` relayed as `fs.list`/`fs.read` with root and traversal checks; 503 offline / 502 agent error / 504 after 10 s / 503 on link close.
- Agent link `GET /api/v1/agent-link` (`@fastify/websocket`): 401 on upgrade via the identity hook, closed on revoke (code 4401), `device.status` on first heartbeat and on close, cadence 60000/10000 by watcher count.
- `core/src/devices/paths.ts`: clean-absolute check (`..`, `%2e%2e`, backslash, NUL), segment-boundary `within`.
- `events.ts`: optional `?watch=<nodeId>` registers a watcher (`onWatch` hook); `server.ts` wires it. `ws`/`@types/ws` devDeps.

## Notes (A)
See `ISSUES.md` row 10.
See `ISSUES.md` row 16.
