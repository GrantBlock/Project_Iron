# S12 launcher contract (what the acceptance tests check)

Written by Lydia (Tester). The coder implements `tools/iron-demo/launcher.mjs` to this; the tests in this folder are the definition of done. Do not change a test to make code pass; ask the Planner.

Run all: `node --test "tools/iron-demo/test/*.test.mjs"` (Node 22, built-ins only, no install). Note: on Node 22 a bare directory argument (`node --test tools/iron-demo/test/`) fails with MODULE_NOT_FOUND whatever the tests are; use the glob (quoted) or `cd tools/iron-demo/test && node --test`.
Real-app check (off by default): `IRON_DEMO_REAL=1 node --test tools/iron-demo/test/hoard.integration.test.mjs`. It starts the real `hoard` row of `tools/iron-demo/apps.json`, so it needs `pnpm install` in `products/hoard/app` first. Placeholders only (`[pc-1]`); no real hosts or keys in this public repo.

## Process
- Start: `node tools/iron-demo/launcher.mjs`, cwd may be anything; the repo root is two levels above `tools/iron-demo/`.
- Env: `IRON_DEMO_PORT` (default 4400), `IRON_DEMO_APPS` (default `tools/iron-demo/apps.json` under the repo root).
- Listens on `127.0.0.1` only (never `0.0.0.0` or `::`). Its stdout/stderr must not mention `0.0.0.0`.
- `apps.json` is re-read on every request.

## apps.json: array of rows
| field | type | rule |
|---|---|---|
| `name` | string | unique, `[a-z0-9-]+`, used in `/apps/{name}/...` |
| `folder` | string | repo-relative, forward slashes; cwd of build and serve |
| `port` | integer | port the app serves on, 127.0.0.1 |
| `path` | string | page path, e.g. `/` or `/hoard/` |
| `node` | string | placeholder host label, e.g. `[pc-1]` |
| `web` | boolean | optional, default `true`; `false` = no web build |
| `note` | string | optional; shown in `/status` (required by convention when `web` is `false`) |
| `build` | string[] | optional argv array, run to the end first |
| `serve` | string[] | argv array, kept running; required unless `web` is `false` |

Commands are argv arrays (`["pnpm","build"]`), never shell strings, run with cwd = the resolved folder. Only commands from the file are ever run.

## HTTP (JSON bodies, `content-type: application/json`)
`GET /status` -> 200 `{ "host": "127.0.0.1", "apps": [ App, ... ] }` in file order, where App =
`{ name, folder, port, path, node, web, note, version, branch, running, status, output }`
- `web`: boolean (true when omitted in the row). `note`: string or `null`.
- `version`: `version` of `<folder>/package.json`, else `null`.
- `branch`: git branch of the launcher's checkout (string; `git rev-parse --abbrev-ref HEAD`).
- `status`: `stopped | building | starting | running | failed`. `running` is `true` exactly when `status` is `"running"`.
- `output`: string; for `failed` the last lines (max 40) of build/serve output; otherwise `""` is fine.

`POST /apps/{name}/start` (body ignored) -> `202 { name, status }` with status `building|starting|running`, returned without waiting for the app. Runs `build` (if any) to the end, then `serve`. Status is `building` during build, `starting` until the port answers, then `running`. Build exit code != 0 -> `failed`, `serve` never started. Start while already building/starting/running -> `200 { name, status }`, no second process.
`POST /apps/{name}/stop` -> `200 { name, status: "stopped" }`: kills the serve process and all its children, port freed before the response or within a few seconds. Stop on a stopped app -> 200, same body.

## Errors (JSON `{ "error": "<message>" }`)
| case | code |
|---|---|
| unknown app name (any case/encoding trick) | 404, nothing started |
| unknown path (`/nope`, `/apps/x`, `/apps/x/restart`) | 404 |
| known path, wrong method (`POST /status`, `GET /apps/x/start`, `DELETE ...`) | 405 |
| start on a row with `web: false` | 409, nothing started |

Request bodies and query strings never carry commands: `{"command":"..."}`, `{"serve":[...]}`, `?command=...` are ignored (or the request refused with 4xx); in no case is anything but the row's own `build`/`serve` run.
