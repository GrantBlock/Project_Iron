# S13 contract (what the acceptance tests check)

Written by Lydia (Tester) before the code, from `S13.md`. Hrongar builds to the names below; the tests are the definition of done. A wrong test goes to `ISSUES.md`, never edited by the Coder. Placeholders only (`[pc-1]`): this repository is public. Launcher API: `tools/iron-demo/test/CONTRACT.md` (`GET /status`, `POST /apps/{name}/start` 202, `POST /apps/{name}/stop` 200). Lines marked (A) are assumptions the tests rely on.

Tests: `src/native/builds/*.test.ts` (main), `src/shell/BuildsPanel.test.tsx` (renderer), `e2e/s13-builds.spec.ts` (browser, `?fake`), `e2e-electron/s13-builds.spec.ts` (Electron, fake launcher in `tests/fixtures/fake-launcher.mjs`).

## 1. Main process: `src/native/builds/service.ts`

```ts
export const LAUNCHER_BASE = "http://127.0.0.1:4400";
export function resolveLauncherBase(env: Record<string, string | undefined>): string | null;
export interface BuildApp { name; folder; port: number; path; node; web: boolean; note: string | null; version: string | null; branch: string | null; running: boolean; status: "stopped"|"building"|"starting"|"running"|"failed"; output: string }
export interface BuildsStatus { online: boolean; apps: BuildApp[] }   // offline: { online: false, apps: [] }
export interface BuildsService { base: string | null; status(): Promise<BuildsStatus>; start(name: string): Promise<{ name: string; status: string }>; stop(name: string): Promise<{ name: string; status: string }> }
export function createBuildsService(deps: { fetch: typeof fetch; env: Record<string, string | undefined> }): BuildsService;
```

- `resolveLauncherBase(env)`: without `SHATTER_E2E === "1"` always `LAUNCHER_BASE` (the URL variable is ignored). With it: unset/empty `SHATTER_IRON_DEMO_URL` gives `LAUNCHER_BASE`; a URL with scheme `http:`, host exactly `127.0.0.1` or `localhost`, no user info, gives its origin (no trailing slash, no path); anything else (other host, `https:`, `[::1]`, `127.0.0.1.evil.com`, user info, not a URL) gives `null` (refused).
- `service.base` = that value. With `null` no request is ever made: `status()` resolves offline, `start`/`stop` reject.
- `status()`: one `GET <base>/status`. Never rejects. Unreachable launcher (fetch rejects), non-200, bad JSON or a body that is not `{apps: []}` of valid rows gives `{ online: false, apps: [] }`. Otherwise `{ online: true, apps }` (rows kept in order; rows that are not valid are dropped). It remembers the names of the last online answer.
- `start(name)` / `stop(name)`: names only. Reject, with no request at all, when `name` is not a string or is not in the last `status()` answer (message matches /unknown app/i); before any `status()` every name is unknown. Otherwise `POST <base>/apps/<encodeURIComponent(name)>/start|stop` (no body needed, no `origin` header, no query); resolve `{ name, status }` of the answer. A launcher error answer rejects with the launcher's `error` text; an unreachable launcher rejects with a message matching /not running/i.
- The new code never imports `child_process` (checked by `no-process.test.ts`).

IPC (`bridge.ts`, `ipc.ts`, `electron/preload.cjs`): `INVOKE_CHANNELS["builds.status"] = "shatter:builds-status"`, `"builds.start"` = `"shatter:builds-start"`, `"builds.stop"` = `"shatter:builds-stop"`; `BRIDGE_KEYS` gains `"builds"`; `window.shatter.builds = { status(): Promise<BuildsStatus>; start(name: string): Promise<{name,status}>; stop(name: string) }`. `BridgeDeps.builds?: Pick<BuildsService, "status"|"start"|"stop">`; the handlers pass only the name (a non-string argument is refused with `ok: false`); an untrusted sender is refused as everywhere.

Main hook (`SHATTER_E2E=1` only): `globalThis.__shatterMain.buildsBase: string | null` = `service.base`.

## 2. Renderer: `src/shell/BuildsPanel.tsx`

`<BuildsPanel backend={BuildsBackend | null} onOpen={(app: BuildApp) => void} pollMs?={2000} />`, `BuildsBackend = { status(): Promise<BuildsStatus>; start(name): Promise<unknown>; stop(name): Promise<unknown> }` (the bridge's `builds`, or the fake). `src/shell/builds.ts`: `buildUrl(app) = "http://localhost:" + app.port + app.path`, `loadBuildsBackend(search, bridge)` (desktop bridge, or the fake only with `?fake` in a dev build, as `wantsFakePorts`), `desktopBuilds(api)`.

In the left panel (`data-testid="sidebar"`), a region named `Project Iron builds` (heading with that text), `data-state="online"|"offline"`, shown even with the launcher offline:
- Polls `backend.status()` on mount and every `pollMs` (2 s) while mounted, and straight after each Start and Stop.
- Online: a list named `Builds`; one `listitem` per app in launcher order with `data-app="<name>"`, containing: the name as text; a dot `<span data-testid="build-dot" data-state="<launcher status>" data-tone="green|amber|red">` (running = green; building, starting = amber; stopped, failed = red; tokens only, the tests never read colours); the version and branch as text when not null (e.g. `0.1.0 · development`); buttons named exactly `Start <name>`, `Stop <name>`, `Open <name>`.
  - `Start` enabled for stopped and failed; `Stop` enabled for building, starting, running; `Open` enabled only for running (A: otherwise `disabled`).
  - `web: false`: no buttons at all; `<span data-testid="build-note">` shows the row's note; its dot is stopped (red).
  - `failed`: `<pre data-testid="build-output">` (or any element with that test id) under the row holds the launcher's `output`.
- Offline (launcher unreachable, refused, or no backend): no list; one `role="status"` element inside the region whose text, with backticks removed and whitespace collapsed, is exactly: `Demo launcher is not running on this PC. Start it with node tools/iron-demo/launcher.mjs (see tools/iron-demo/README.md).` (the command may be a `<code>` element).
- A Start/Stop that rejects shows `role="alert"` with the error message; the rows stay.
- Clicking `Open <name>` calls `onOpen(app)` once. The Shell opens a web view (T7's, see below) at `buildUrl(app)` in the session in front; with no session in front (empty area or Settings) first it creates or reuses the session named `Project Iron demos`, brings it to front and opens there. Opening twice never creates a second `Project Iron demos`. Stop closes nothing: the view, tabs and other rows stay.

Hook (`reference/HOOK.md`, version 1): `builds: { online: boolean, apps: { name: string, status: string, running: boolean, web: boolean }[] }`, default `{ online: false, apps: [] }`, from the last answer.

## 3. Browser test door (dev build, `?fake` only; `src/shell/buildsFake.ts`)

`window.__shatterFake.builds` (added in place; the other fakes' fields stay):
```ts
{
  online: boolean;                        // default true; false = every call fails as an unreachable launcher
  apps: BuildApp[];                       // launcher /status rows; default: the 3 below
  startDelayMs: number;                   // building -> starting -> running; default 300
  stopDelayMs: number;                    // running -> stopped; default 200
  calls: { op: "status" | "start" | "stop"; name?: string }[];   // every call, in order
  set(patch: { online?: boolean; apps?: BuildApp[]; startDelayMs?: number; stopDelayMs?: number }): void;
}
```
Default apps (all `running: false`, `status: "stopped"`, `output: ""`, `node: "[pc-1]"`):
| name | folder | port | path | web | note | version | branch |
|---|---|---|---|---|---|---|---|
| `hoard` | `products/hoard/app` | 4401 | `/hoard/` | true | null | `0.1.0` | `development` |
| `collide` | `products/collide/app` | 4402 | `/` | true | null | `0.2.0` | `development` |
| `netting` | `products/netting` | 4403 | `/` | false | `no web build yet (desktop app only)` | null | `development` |

`start(name)`: status becomes `building`, then `starting`, then `running` (`running: true`) after `startDelayMs` in all; `stop(name)`: `stopped` after `stopDelayMs`. The fake answers like the launcher (unknown name rejects). `online: false` makes `status` resolve offline and `start`/`stop` reject (not running). Open shows T7's iframe stand-in (`data-testid="web-view"`, `src` = `buildUrl(app)`); the e2e answers that URL with `page.route`.

## 4. Electron

- `window.shatter.builds` is the real IPC above; main builds every URL from `service.base`; `SHATTER_IRON_DEMO_URL` is read only under `SHATTER_E2E=1`.
- Open shows T7's real `<webview>` (`data-testid="web-view"`, tag `webview`, `partition="shatter-web"`, `src` = `buildUrl(app)`), View only.
- Fake launcher fixture `tests/fixtures/fake-launcher.mjs` (written by Lydia): `createFakeLauncher({ apps })` implements the launcher contract (Host/Origin loopback check, 404/405/409, `start` building then running, `stop` stopped, the row with `page: true` serves a real page on its own free port while running); `listen(port = 0, host = "127.0.0.1")` resolves the port, `close()`, `requests: { method, url }[]`.
