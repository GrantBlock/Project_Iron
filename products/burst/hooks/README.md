<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Burst hook for Claude Code (B11)

`burst-hook.mjs` turns Claude Code session hooks into Burst runs. Node 22, no dependencies, nothing to install.

| Hook event | RunEvent posted | `seq` | `payload.status` |
| --- | --- | --- | --- |
| `SessionStart` | `started` | 1 | `running` |
| `Stop` | `ended` | 2 | `succeeded` |

`runId` is the Claude Code `session_id`. `seq` comes from the event, not a counter or the clock, so the same hook firing twice is the same `(runId, seq)` and the Netting Agent applies it once. Other hook events are ignored.

**`Stop` fires after every turn, not only at session end (A).** So the run is marked `ended` / `succeeded` at the first turn's end; later `Stop`s repeat seq 2 and the Netting Agent ignores them. A run that is still open after its first turn shows as ended. Open question for Grant (below).

## Opt-in rule
The hook posts only when a file named `.burst-opt-in` is in the hook payload's `cwd` or one of its parent folders (A). The walk upward stops at the git root (the first folder with a `.git` entry, which is still checked) or at the filesystem root, so a session started in a subfolder of an opted-in repo posts, and a folder above a repo never opts it in. Without the file the hook posts nothing and exits. To opt a project in:

```sh
touch .burst-opt-in
```

## Never fails the session
The hook always exits 0. Problems (no URL, server down, a non-2xx answer, bad JSON) go to stderr. The request times out after 2.5 s and the whole script stops after 4 s.

## Environment
| Variable | What |
| --- | --- |
| `BURST_AGENT_URL` | Base URL of the Netting Agent, e.g. `[netting-agent-url]` (no trailing slash needed). Unset: nothing is posted. Use `https://` (the token is sent in the clear over `http://`); plain `http://` only for `localhost`, such as the fake. |
| `BURST_TOKEN` | Sent as `Authorization: Bearer <token>`. Keep it out of the repository: set it in your shell or the machine's secret store. |

## Example `settings.json`
In `~/.claude/settings.json` (all projects; only opted-in ones post) or a project's `.claude/settings.json`. Replace `[path-to-repo]` with where this repository is checked out.

```json
{
  "env": {
    "BURST_AGENT_URL": "[netting-agent-url]"
  },
  "hooks": {
    "SessionStart": [
      { "hooks": [{ "type": "command", "command": "node [path-to-repo]/products/burst/hooks/burst-hook.mjs" }] }
    ],
    "Stop": [
      { "hooks": [{ "type": "command", "command": "node [path-to-repo]/products/burst/hooks/burst-hook.mjs" }] }
    ]
  }
}
```

`BURST_TOKEN` is not in the snippet on purpose: set it outside any committed file.

## Try it against the fake
```sh
cd products/burst/app && pnpm fake            # prints the fake's URL
mkdir -p /tmp/demo && touch /tmp/demo/.burst-opt-in
echo '{"hook_event_name":"SessionStart","session_id":"demo-1","cwd":"/tmp/demo"}' \
  | BURST_AGENT_URL=<fake url> BURST_TOKEN=test-token node ../hooks/burst-hook.mjs
```
The fake creates an unknown session as a manual Claude Code run (`GET /api/runs/demo-1` is `running`; after `Stop`, `succeeded`).

## Open questions for Grant
- Should a run end at the first `Stop` (now), or should `ended` be sent on `SessionEnd` instead and `Stop` only mark turns?

## Tests
`burst-hook.test.ts` (Lydia, acceptance) and `burst-hook-map.test.ts` (Coder) run with `pnpm test` in `products/burst/app`.
