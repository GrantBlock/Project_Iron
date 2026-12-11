# `window.__shatter.state()`: the read-only test hook (version 1)

T1 (T2 fields added below), written by Lydia (Tester) before the app. Used by the acceptance tests (`e2e/`, `e2e-electron/`) and the reference harness (`reference/`). Same rules as Collide's `window.__collide` (`../../collide/prototype-checks/HOOK.md`).

## Rules

- `window.__shatter` is defined once the shell is ready; tests wait for `typeof window.__shatter.state === "function"`.
- `state()` returns a **fresh plain object** on every call (JSON-safe, prototype `Object.prototype`). Changing it never changes the app, and two calls never share objects.
- Read only: there is no setter. Tests change the app through the visible UI (or, for the theme only, the documented pref below).
- Later tasks add fields and keep these; a field changes meaning only with a new `version`.

## Version 1 fields (app)

| Field | Type | T1 default | Meaning |
| --- | --- | --- | --- |
| `version` | `1` | `1` | Hook version. |
| `view` | `string` | (A) `"empty"` | What the viewing area shows; T1 has only the empty session area. |
| `tabs` | `array` | `[]` | The open session tabs (T2 defines their items). |
| `theme` | `"system" \| "light" \| "dark" \| "aura"` | `"aura"` | The theme. |
| `aura` | Aura ground (`"sage"`, …, `"lichen"`, …) | `"lichen"` | The Aura ground. |
| `sidebar` | `{ left: boolean, right: boolean }` | `{ left: true, right: true }` | Left sidebar and right sidebar (Clipboard) shown. |
| `mode` | `"host" \| "connected"` (A) | `"host"` | Settings mode: Shatter host or Connected PC (Collide's server / client renamed). |
| `port` | `number` | `3600` | The Shatter host port (D5). |

## Fields added in T2 (still version 1; written by Lydia before the code)

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `sessions` | `{ id: string, name: string, state: "wip" \| "usable" \| "archived", pinned: boolean, tags: string[] }[]` | `[]` | The sessions in the order the left panel's Sessions list shows them: pinned first, then newest `lastActivity` first. Sample sessions (only with `?sample` in the URL) carry the tag `"sample"`. |
| `activeSession` | `string \| null` | `null` | The id of the session whose tab is in front; `null` when the empty session area or Settings is in front. |
| `tabs[].sessionId` | `string \| null` | — | Every tab item gains it: the session a `"session"` tab shows, `null` for Settings. A session tab has `kind: "session"` and `title` = the session's name (it follows a rename). `view` is `"session"` while one is in front. |

## On the design screens

`reference/screens-support.js` (the shim for the design tool's missing `support.js`) gives the screens the same hook with the fields the screens have: `{ version: 1, view, sidebar: { left, right } }`, read from the screen component's `state` (`view`, `left`, `right`; a screen without `left`/`right` reports `true`). Reference specs use only these fields.

## Selectors and prefs the tests rely on

- Inline mark: `<svg data-testid="shatter-mark" fill="currentColor" viewBox="0 0 64 64">` with the path data of `design/icons/shatter-mark.svg` (component `src/ds/ShatterMark.tsx`). No `<img>` of the mark or of the coloured icon in the app.
- Panel buttons (as on screens 1 and 1c): `Show or hide left panel` and `Show or hide clipboard`, each with `aria-pressed`; the right sidebar is `<aside aria-label="Clipboard">`; the left sidebar is a complementary landmark of its own.
- T2 Sessions (left panel `<aside aria-label="Sessions">`): button `New session`; `<input type="search" aria-label="Search">`; a list (role `list`) named `Sessions`, one `listitem` per session with a button named exactly the session's name (opens or goes to its tab), the state as visible text, `sample` for a sample session, and a button `Options for <name>` opening a menu with the menuitems `Rename`, `Pin` / `Unpin`, `Mark wip`, `Mark usable`, `Mark archived`; Rename shows a textbox `Session name` (Enter saves). Settings has a text field `Save location` (browser build).
- T2 browser-build sessions: kept in `localStorage["shatter.sessions"]` (A) so a reload lists them again; samples are never saved. In the desktop app they live in the save location (`settings.json` field `saveLocation`, `""` = `<home>/Shatter/sessions` (A)), one folder per session (D19).
- Theme pref: `localStorage["shatter.theme"]` (`system | light | dark | aura`) and `localStorage["shatter.aura"]` (an Aura ground), read on start; Settings → Appearance writes the same keys.

## Main-process test hook (Electron, tests only)

With `SHATTER_E2E=1` in the environment (set by `e2e-electron/launch.ts`; ignored by a packaged app), the main process sets `globalThis.__shatterMain`, read only through Playwright's `electronApp.evaluate`:

| Field | Type | Meaning |
| --- | --- | --- |
| `tray` | `Electron.Tray` | The app's tray icon. |
| `trayToolTip` | `string` | The text given to `tray.setToolTip` (`"Shatter"`). |
| `trayIcon` | `string` | Absolute path given to `new Tray(...)` (`electron/icons/icon.png`, or `.ico` on Windows). |
| `windowIcon` | `string` | Absolute path given to `new BrowserWindow({ icon })` (`electron/icons/icon.png`, or `.ico` on Windows). |

Electron has no getters for a tray's tooltip or a window's icon, so the main process records what it passed.

## T3: mesh VPN (`vpn`)

T3, written by Lydia before the code. Added field (version stays `1`; T1 fields unchanged):

| Field | Type | Meaning |
| --- | --- | --- |
| `vpn.state` | `"off" \| "connecting" \| "connected" \| "dropped" \| "not-installed"` | The watcher's state (`src/native/vpnWatcher.ts`, polls `tailscale status --json` every 2 s). `dropped`: the route went down (Running → Stopped, or the CLI failed) without the user disconnecting. |
| `vpn.self` | `{ name, address, online } \| null` | This PC (Tailscale Self): HostName, first TailscaleIP, Online. `null` before the first answer and when not installed. |
| `vpn.nodes` | `[{ name, address, online }]` | Self first, then the peers by name. No other keys (no OS, no login). |

Selectors: header `role="status"` named `Mesh VPN`, visible text `Off` / `Connecting` / `Connected` / `Dropped` / `Not installed` and `data-state` = `vpn.state`; in the left panel (`data-testid="sidebar"`) a button `Connect` (off, not installed) or `Disconnect` (connecting, connected, dropped) and a list named `Nodes` above Sessions, each item with the node name and the word `online` or `offline`.

Test-only browser fake: in a dev build without `window.shatter`, the URL query `fakeVpn=1` runs the watcher over an in-page fake and sets `window.__shatterFake = { vpn: { backend, connectDelayMs, drop(), set({ backend }) } }` (see `e2e/t3-vpn.spec.ts`). Never present otherwise.

Electron: the CLI is `SHATTER_TAILSCALE_BIN` (A) when set, else `tailscale` on PATH. Tests use `tests/fixtures/fake-tailscale.mjs` with its state file in `SHATTER_FAKE_TAILSCALE_STATE`.

## Fields added in T4 (still version 1; written by Lydia before the code)

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `transfers` | `{ id: string, kind: "snip" \| "markdown", name: string, from: string, at: string }[]` | `[]` | The last 20 clips that came from Collide (clip `origin: "collide"`, any session), newest first: `id` = clip id, `kind` = clip type, `name` = markup folder or `.md` file name, `from` = the clip's `sourcePC`, `at` = the host's `createdAt` (ISO 8601). Clips of other origins are not in it. |

### T4 selectors and test-only injection

- Right sidebar `<aside aria-label="Clipboard">` holds a list (role `list`) named `Clipboard`: the active session's communal clips, newest first, one `listitem` per clip with the clip's name, the origin label (`Collide` for `collide`) and the source PC as visible text. Switching session tabs switches the list. T5 adds the row actions and Copies.
- `window.__shatterFake = { clipAdded(clip) }`: dev builds only (`import.meta.env.DEV`) and only with `?fake` in the URL. It delivers a Clip (`src/native/clip.ts`) as the host's `clip-added` event would. Absent in production builds and without `?fake`.
- Host wire format (main process, not the renderer hook): `POST /sessions/:id/clips` (JSON, files as base64), `GET /sessions/:id/clips`, `GET /sessions/:id/clips/:clipId/files/:name`, SSE `event: clip-added` with the Clip as data; stored as `<save>/<slug>/clips/<clipId>.json` + `<clipId>/<file>`. Full contract in the headers of `src/native/host/clips.test.ts`, `src/native/collide/watcher.test.ts` and `src/native/collide/transfer.test.ts`.
