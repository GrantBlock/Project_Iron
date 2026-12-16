# Iron demo launcher (`tools/iron-demo/`)

A small local service that starts, stops and reports the Project Iron demo apps on one PC (`[pc-1]`), from one list, `apps.json`. Shatter's Builds panel (S13) calls it. Shatter Run 2, ticket `products/shatter/tickets/S12.md`; the binding contract is `test/CONTRACT.md`.

- Node 20+ built-ins only: nothing to install for the launcher itself.
- Listens on `127.0.0.1` only (never `0.0.0.0` or `::`); calls from other PCs are out of scope in Run 2 (A).
- Runs **only** the argv arrays written in `apps.json`. Request bodies, query strings and headers are never read for commands.

## Run it

```sh
node tools/iron-demo/launcher.mjs          # from any folder; listens on http://127.0.0.1:4400
```

| env | default | what |
|---|---|---|
| `IRON_DEMO_PORT` | `4400` | launcher port |
| `IRON_DEMO_APPS` | `tools/iron-demo/apps.json` | another apps file (the tests use this) |
| `IRON_DEMO_START_TIMEOUT_MS` | `180000` | how long `serve` may take to answer on its port before the app is `failed` (A) |

Stop it with Ctrl+C (or SIGTERM): every app it started is stopped with it (whole process tree).

**First time on a PC:** each app needs its dependencies once: `pnpm install --frozen-lockfile` in `products/hoard/app`, `products/frag/app`, `products/distill/app`, `products/burst/app` and `products/jolt/app`, plus `products/jolt/format` and `products/jolt/client` (Jolt's app imports both by relative path). `node_modules` is git-ignored.

```sh
curl -s http://127.0.0.1:4400/status
curl -s -X POST http://127.0.0.1:4400/apps/hoard/start     # then http://127.0.0.1:4318/hoard/
curl -s -X POST http://127.0.0.1:4400/apps/hoard/stop
```

## API (JSON)

| request | answer |
|---|---|
| `GET /status` | `200 { host: "127.0.0.1", apps: [App, ...] }` in file order |
| `POST /apps/{name}/start` | `202 { name, status }` (`building`/`starting`), without waiting; `200` if already building/starting/running (no second process) |
| `POST /apps/{name}/stop` | `200 { name, status: "stopped" }`; the serve process and all its children are killed and the port freed |

App = `{ name, folder, port, path, node, web, note, version, branch, running, status, output }`:
- `status`: `stopped`, `building` (build running), `starting` (serve started, port not answering yet), `running` (port answers on 127.0.0.1), `failed`. `running` is `true` only for `running`.
- `output`: for `failed`, the last 40 lines of build/serve output (with a `[iron-demo]` line saying why); otherwise `""`.
- `version`: `version` of `<folder>/package.json`, else `null`. `branch`: the git branch of this checkout (same for every app).

Errors are `{ "error": "..." }`: unknown app (exact, case-sensitive name, no decoding tricks) `404`; unknown path `404`; wrong method `405`; start on a `web: false` row or on a row that fails the checks below `409`; unreadable apps file `500`.

Start = the row's `build` (if any) to the end, then `serve`, kept running. A build that exits non-zero makes the app `failed` and `serve` never runs. If the port already answers before `serve` starts, the app is `failed` ("port already in use") rather than reporting someone else's server as running. A serve that exits by itself is `failed` with its output.

## `apps.json`

An array of rows; the file is read again on every request, so a new or changed row shows in the next `/status` without a restart.

| field | type | rule |
|---|---|---|
| `name` | string | unique, `[a-z0-9-]+`, used in `/apps/{name}/...` |
| `folder` | string | repo-relative with `/`, no `..`; cwd of build and serve |
| `port` | integer | the port `serve` listens on (127.0.0.1) |
| `path` | string | page path, starts with `/` (e.g. `/hoard/`) |
| `node` | string | placeholder host label, e.g. `[pc-1]` |
| `web` | boolean | optional, default `true`; `false` = no web build (listed with its `note`, start refused) |
| `note` | string | optional, shown in `/status`; required when `web` is `false` |
| `build` | string[] | optional argv, run to the end first |
| `serve` | string[] | argv, kept running; required unless `web` is `false` |

Commands are argv arrays, never shell strings, and the first element must be `pnpm`, `node` or `npx` (checked again by the launcher before anything runs). `node` runs with the launcher's own Node. On Windows `pnpm`/`npx` are `pnpm.cmd`/`npx.cmd`, run through `cmd.exe /d /s /c` with the row's own arguments only; a row whose arguments hold a character `cmd.exe` would interpret (`" & | < > ^ % !`, newlines) is refused there.

### Rows today (A, Shatter Run 2)

| name | port | page | build | serve |
|---|---|---|---|---|
| `hoard` | 4318 | `/hoard/` | `pnpm build` | `pnpm fake` (Hoard's fake Netting server; serves `dist/` under `/hoard/`, port from `HOARD_FAKE_PORT`, default 4318) |
| `frag` | 4401 | `/` | `pnpm exec vite build` (web only, no Electron bundle) | `pnpm exec vite preview --port 4401 --strictPort --host 127.0.0.1` |
| `distill` | 4402 | `/` | `pnpm build:web` (T13, out dir `dist-web/`) | `node ../../../tools/iron-demo/static.mjs dist-web --port 4402 --spa` |
| `jolt` | 4403 | `/` | `pnpm exec vite build` | `pnpm exec vite preview --port 4403 ...` (Netting data needs `?agent=<Agent address>`) |
| `burst` | 4404 | `/` | `pnpm exec vite build` | `pnpm exec vite preview --port 4404 ...` (production page has no data source; ISSUES 23) |
| `netting-desktop` | 4405 | `/` | none | `node ../../../tools/iron-demo/static.mjs . --port 4405` |

### How a later run adds or changes its row

Each app's own run owns its row. To add one: append an object to `apps.json` with the fields above, a free port, commands that use that app's existing scripts, and a placeholder `node`; then run `node --test "tools/iron-demo/test/*.test.mjs"` (the `apps-json` test checks the file). No launcher restart is needed. An app without a browser build gets `"web": false` and a `note` (e.g. `"no web build yet (Distill T13)"`).

## `static.mjs`

For apps that are plain folders (Distill's `dist-web/`, the Netting desktop): `node static.mjs <root> --port <n> [--spa]`. Binds `127.0.0.1`; `<root>` is relative to the row's folder; a directory serves its `index.html` (a directory asked without its trailing `/` is redirected); `--spa` answers a missing path without a file extension with `index.html`; nothing outside `<root>` is served; GET and HEAD only.

## Start with Windows, no window (A)

`start-hidden.vbs` runs `node launcher.mjs` hidden, with output appended to `tools/iron-demo/launcher.log` (git-ignored). Node 20+ must be on PATH.

1. In Explorer open `tools\iron-demo\` in the checkout on `[pc-1]`, right-click `start-hidden.vbs`, **Show more options**, **Create shortcut**.
2. Press Win+R, type `shell:startup`, Enter: the Startup folder opens.
3. Move the shortcut into it.
4. Sign out and in (or double-click the shortcut): no window appears; `http://127.0.0.1:4400/status` answers in a browser.

To stop it: Task Manager, Details, end the `node.exe` whose command line ends in `launcher.mjs` (add the Command line column), then end any app's `node.exe` left on its port (`netstat -ano | findstr :4318` gives the PID); or stop each app through `POST /apps/{name}/stop` first. To remove the start-up: delete the shortcut from the Startup folder.

## Tests

```sh
node --test "tools/iron-demo/test/*.test.mjs"                               # Lydia's acceptance tests
IRON_DEMO_REAL=1 node --test tools/iron-demo/test/hoard.integration.test.mjs # real Hoard on 4318 (needs its pnpm install)
```
