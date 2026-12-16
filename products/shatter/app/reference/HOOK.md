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

## Fields added in T5 (still version 1; written by Lydia before the code)

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `clipboard` | `{ id: string, name: string, type: string, origin: string, sourcePC: string, flagged: boolean }[]` | `[]` | The right sidebar's **Clipboard** list: the active session's communal (pinned) clips, newest first; `[]` when no session is in front. |
| `copies` | same shape | `[]` | The **Copies** list: this PC's local clips of the active session, newest first (the clip count limit applies). `flagged` is `true` for a masked clip. |
| `rightSidebar` | `{ open: boolean, clipboardCollapsed: boolean, copiesCollapsed: boolean }` | `{ open: true, clipboardCollapsed: false, copiesCollapsed: false }` | `open` equals `sidebar.right`; the two others follow the section toggles. |

### T5 selectors and test-only injection

- `<aside aria-label="Clipboard">` holds exactly two regions, top to bottom `Clipboard` then `Copies` (Run 1: no Frag rows or placeholders, the word "Frag" nowhere in it); Copies reaches the bottom of the sidebar. Each region has a heading named exactly as the region, holding a toggle button of the same name with `aria-expanded` (collapsed hides its list).
- Clipboard: list `Clipboard` (T4), rows with buttons `Copy`, `Unpin`, `Open`. Copies: list `Copies`, rows with buttons `Pin`, `Copy`; origin labels `Claude`, `ChatGPT`, `Claude Code`, `Other app` (`Collide` from T4); a masked row shows `Masked` and its `Pin` is disabled. Pin moves the row to Clipboard.
- Copies has a button `Pull` (`aria-expanded`) showing a list `Other PCs` (previews of the active session from the other PCs, masked ones never shown), each row with a `Pull` button; a pulled clip joins Copies with the PC it came from.
- Both lists show 5 rows, then the list element itself scrolls.
- Settings card: spinbuttons `Clip count` (min 5, max 15, default 10) and `Storage limit (MB)` (default 250), saved by the card's `Save` into `localStorage["shatter.settings"]` (`clipCount`, `storageLimitMB`); a count outside 5–15 is `aria-invalid="true"` and disables Save.
- `window.__shatterFake` (dev builds, `?fake` only) adds `copy(localClip)` (a capture on this PC), `clipRemoved({ id, sessionId })` (the host's `clip-removed`) and `peerClips(pc, previews)` (what another PC answers to Pull). In the browser build with `?fake`, Pin and Unpin act on a simulated host.
- Main process (not the renderer hook): capture, history, Pin and the peer responder in `src/native/clipboard/`; host routes `DELETE /sessions/:id/clips/:clipId`, `GET /peers`, `GET /sessions/:id/peers/:pc/clips[/:clipId]`, `POST /peer-replies/:requestId`, `GET /events?pc=<name>` with SSE `peer-request` and `clip-removed`. Full contract in the headers of `src/native/clipboard/capture.test.ts`, `history.test.ts`, `markdown.test.ts`, `peer.test.ts`, `src/native/host/clips-t5.test.ts`, `src/native/safety-t5.test.ts` and `e2e/t5-clipboard.spec.ts`.

## Fields added in T6 (still version 1; written by Lydia before the code)

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `summaries` | `{ id: string, source: "hook" \| "pasted" \| "grant", savedTo: string }[]` | `[]` | The active session's summaries, oldest first; `savedTo` is `summaries/<YYYY-MM-DD>-<n>.md` (A). `[]` when no session is in front. |
| `inbox` | `{ unsorted: { name: string, kind: "summary" \| "clip", session: string \| null }[] }` | `{ unsorted: [] }` | Inbox files that matched no session (R10b), in the inbox's `unsorted/` folder (A). |

### T6 selectors and test-only injection

- Session tab: region `Summary` with textbox `Summary request`, buttons `Copy request` and `Save summary`, textbox `Pasted reply`, list `Summaries` (rows with a source label and `View`), `View` shows an `article` named `Summary text`; button `Disconnect` opens dialog `End session` with `Request summary` and `Not now` (A). Unapproved wording shows `Draft (not yet approved by Grant)`.
- Settings (same card and Save as T5): textarea `Claude Code project folders`, textbox `Summary request wording` (placeholder `[Summary request wording]`), saved as `claudeCodeFolders` and `summaryRequest` in `localStorage["shatter.settings"]`.
- `window.__shatterFake` (dev, `?fake`) adds `summaryAdded(summary, body)` and `inboxUnsorted(items)`.
- Main process: `bin/shatter.mjs`, inbox router `src/native/inbox/`, local port `src/native/local/` (127.0.0.1:3601), host routes `/sessions/:id/summaries`. Contracts in the headers of `src/native/cli/shatter.test.ts`, `src/native/inbox/router.test.ts`, `src/native/local/server.test.ts`, `src/native/host/summaries.test.ts`, `src/t6-hook-doc.test.ts` and `e2e/t6-claude-code.spec.ts`.

## Fields added in T7 (still version 1; written by Lydia before the code)

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `shortcuts` | `{ id: string, label: string, type: "web" \| "vnc" \| "claude-code" \| "folder" \| "app", target: string, opensIn: "viewing-area" \| "vnc-embedded" \| "external" }[]` | `[]` | The active session's shortcuts in saved order (`shortcuts.json`); `[]` when no session is in front. The first one is the primary shortcut (Resume, A). |
| `viewer` | `{ mode: "none" \| "view-only" \| "control", shortcut: string \| null, stale: boolean, staleSince: string \| null }` | `{ mode: "none", shortcut: null, stale: false, staleSince: null }` | The active session's web view: `mode` `"none"` when none is open; `shortcut` the id of the shortcut it shows; `stale` while the stale banner shows (VPN dropped or the page stopped answering), `staleSince` the ISO time of "Last frame at". |

### T7 selectors, test-only fakes and the main-process hook

- Session tab: region `Shortcuts` (button `Add shortcut`; dialog `Add shortcut` / `Edit shortcut` with textbox `Label`, combobox `Type`, textbox `Target`, buttons `Save`, `Cancel`; list `Shortcuts`, each row a button named by the label, `Edit <label>`, `Delete <label>`, and `data-health` = `online` / `offline` / `unknown` with the visible word for the first two). A refused target shows a `role="alert"` with the reason.
- Viewing area: region `Viewing area` with toolbar `Session bar` (buttons `View only` and `Control` with `aria-pressed`, `Close view`), `data-testid="web-view"` (an Electron `<webview>`; an `<iframe>` stand-in only in a dev build with `?fake`) with `src` = the target, `data-testid="view-only-overlay"` (View only), `data-testid="control-frame"` (Control, red), `data-testid="stale-banner"` ("Last frame at HH:MM") and `data-stale="true"` on the view's container while stale.
- Sessions list: button `Resume <session name>` on a session that has a shortcut; session `Options for <name>` menu item `Copy as Markdown`.
- `window.__shatterFake` (dev, `?fake`) adds `webStalled(stalled: boolean)` and the getter `externalOpens: { type, target }[]` (what folder, claude-code and app shortcuts asked to open; a browser cannot open them).
- Main process (`SHATTER_E2E=1` only): `globalThis.__shatterMain.openedPaths: string[]` — each path the app would pass to `shell.openPath`, in order; with the hook set nothing is really opened and `openPath` answers `""`. A path the checks refuse or that does not exist is never recorded.
- Code contracts (units): `src/native/shortcut.ts`, `src/native/shortcuts/{paths,opener,markdown}.ts` and `src/native/host/storage.ts` (`getShortcuts`, `saveShortcuts`); read the headers of their `*.test.ts` files.

## Fields added in T8 (still version 1; written by Lydia before the code)

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `vnc` | `{ state: "none" \| "connecting" \| "connected" \| "disconnected", target: string \| null, viewOnly: boolean, fit: boolean, fullscreen: boolean, frames: number, barHidden: boolean }` | `{ state: "none", target: null, viewOnly: true, fit: true, fullscreen: false, frames: 0, barHidden: false }` | The active session's embedded VNC view. `state` `"connecting"` from open until the first frame is drawn, `"connected"` after it, `"disconnected"` when the server or bridge closed it (the view stays with the text "Connection closed" until Close or Disconnect), `"none"` when no VNC view is open. `target` the shortcut's `host:port` as connected (the port filled in from Settings → VNC ports when the shortcut has none). `viewOnly` mirrors noVNC's `viewOnly` (true until Control). `fit` the Fit toggle (default on). `fullscreen` the document's fullscreen element is the view. `frames` the number of framebuffer updates drawn. `barHidden` the session bar has auto-hidden (improvement 5). |
| `viewer` (T7) | same as T7 | | Also follows a VNC view: `mode` `"view-only"` / `"control"`, `shortcut` the id of the `vnc` shortcut, `stale` false; `"none"` and `null` when no view (web or VNC) is open. |

### T8 selectors, Settings fields and test-only doors

- Viewing area (region `Viewing area`): `data-testid="vnc-view"` holding noVNC's `<canvas>`; toolbar `Session bar` (the same toolbar as T7) with buttons `View only` and `Control` (`aria-pressed`), `Fit` (`aria-pressed`, default pressed), `Send keys` (Ctrl+Alt+Del; disabled in View only), `Full screen`, `Disconnect` (in the toolbar this only disconnects the view and stops the helper's server; the session tab's own `Disconnect` that opens `End session` is unchanged), `Close view`. Control: `data-testid="control-frame"` (red) as T7; `data-testid="vnc-ended"` with `Connection closed` when the connection ended without Disconnect. The bar hides itself after 3 s without pointer movement over the viewing area (A) (`data-hidden="true"`, hook `barHidden`) and comes back on pointer movement or keyboard focus.
- Settings (card `Remote viewing`, saved with the same `Save`, kept in `localStorage["shatter.settings"]`): textbox `VNC ports` (placeholder `[VNC ports]`, empty until Grant decides; numbers separated by commas or spaces, saved as `vncPorts: number[]`; the first is the port used when a `vnc` shortcut's target has none, else 5900 (A); a bad token shows a `role="alert"` and saves nothing), textbox `Control rule` (placeholder `[Control rule]`, free text, saved as `controlRule: string`; shown to the viewer as the title of the Control button (A); not enforced until Grant defines it).
- Browser dev stand-in (`?fake` only, never in a production build): noVNC connects to `ws://<page host>/vnc?target=<host>:<port>`; the e2e answers it with `page.routeWebSocket` (a fake RFB server behind it). In Electron the same URL is the Shatter host's own port (the bridge, `src/native/vnc/bridge.ts`), asked for through the preload bridge.
- Main process (`SHATTER_E2E=1` only): env `SHATTER_VNC_BIN` (the program the helper starts instead of UltraVNC: `tests/fixtures/fake-rfb.mjs` through a wrapper script; arguments `--bind <addr> --port <port>`, password in env `SHATTER_VNC_PASSWORD`) and `SHATTER_FAKE_CREDENTIALS` (a JSON file standing in for Credential Manager). The helper is asked to start only for a `vnc` shortcut whose host is this PC (127.0.0.1, localhost, this PC's node name or mesh address, A) and whose port does not answer yet; a port that already answers is only connected to and is never stopped by Disconnect.
- Contracts (units): `src/native/vnc/{bridge,target}.ts`, `src/native/helper/{index,adapter}.ts` and `src/native/adapters/credentials.ts`; read the headers of their `*.test.ts` files. Fake servers: `tests/fixtures/fake-rfb.mjs`.

## Fields added in T9 (still version 1; written by Lydia before the code)

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `savedPorts` | `Record<string, number[]>` | `{}` | Saved ports per node (Settings → Open port → Saved ports, and the dialog's Save port), in saved order; kept in `localStorage["shatter.settings"].savedPorts`. |
| `portConnections` | `{ node: string, port: number, kind: "web" \| "vnc", target: string }[]` | `[]` | The PortConnections opened in the active session (D23), in opening order; the same node:port is never listed twice; `[]` when no session is in front. `target` is `http://node:port` (80 and 443 without the port, 443 as `https`) for web and `node:port` for vnc. |
| `openPort` | `{ open: boolean, scanning: string \| null, scanned: { node: string, ports: number[] }[] }` | `{ open: false, scanning: null, scanned: [] }` | `open` while the Open port dialog shows; `scanning` the node being scanned; `scanned` the latest scan per node (first scan first), open ports ascending. Nothing is ever scanned without a click (R8). |
| `viewer` / `vnc` (T7, T8) | as before | | A web PortConnection fills `viewer` with `shortcut: null`; a vnc one fills `vnc` with `target: "node:port"`. |

### T9 selectors, Settings field and test-only doors

- Left panel: buttons `Open port` and `New VNC session` (disabled with no session in front). Dialog `Open port`: textbox `Node and port`, buttons `Open`, `Save port`, `Close`, list `Port nodes` (a listitem per node, button `Scan <node>`, list `Ports of <node>` of buttons `<node>:<port>` with `data-saved` / `data-open`, text `No open ports`), `role="alert"` for bad input. Dialog `New VNC session`: list `VNC nodes` of buttons named by node.
- Settings (card `Open port`, same `Save`): textbox `Saved ports` (placeholder `[Saved ports]`, `node:port` tokens separated by commas or spaces, saved as `savedPorts`; a bad token shows a `role="alert"` and saves nothing).
- `window.__shatterFake.ports` (dev, `?fake` or `?fakeVpn=1`): `open` (ports that answer, by node address), `set(open)`, `attempts` (every connection the real scanner tried). The `?fake` and `?fakeVpn=1` doors share one `__shatterFake` object.
- Main process (`SHATTER_E2E=1` only): env `SHATTER_SCAN_HOSTS` (node → address to connect to), `SHATTER_SCAN_PORTS` (ports to try instead of the common list), `SHATTER_LOCAL_PORT` (the T6 local port).
- Contracts (units): `src/native/ports/{parse,scanner}.ts`; headers of `src/native/ports/*.test.ts`, `e2e/t9-open-port.spec.ts`, `e2e-electron/t9-open-port.spec.ts`.

## Fields added in T10 (still version 1; written by Lydia before the code)

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `savedChats` | `{ id: string, label: string, kind: "claude-code" \| "agent-chat", node: string, port: number, chatRef: string, pinned: boolean }[]` | `[]` | The saved chats of the ACTIVE session in the order the left panel's Saved chats list shows them: pinned first, then newest `createdAt` first; `[]` when no session is in front. Entries whose `chatRef` fails `parseChatRef` may be left out (A). Opening a chat fills `vnc` / `portConnections` as T8/T9 do. |

### T10 selectors and test-only doors

- Left panel (`data-testid="sidebar"`): region `Saved chats` with button `Save chat` (disabled with no session in front) and list `Saved chats` (listitem: button named by the label = Open, `Claude Code` / `Agent Chat`, `node:port`, button `Options for <label>` with menuitems `Rename`, `Pin` / `Unpin`, `Delete`; Rename = textbox `Chat name`, Enter saves). Dialog `Save chat`: textbox `Name`, combobox `Type` (`claude-code`, `agent-chat`), textbox `Node and port`, textbox `Chat reference`, buttons `Save`, `Cancel`, `role="alert"` for a bad value. `role="status"` mentioning "helper" when Open ran without the helper (the VNC desktop opens, R9).
- chatRef (A): `claude-code` = `https://claude.ai/code/<id>` or `https://claude.ai/chat/<id>` exactly (no port, credentials, query, fragment or trailing slash); `agent-chat` = a plain id of A-Z a-z 0-9 _ - (1..128). Anything else is refused when saving, when reading `saved-chats.json`, and again before the helper request.
- Browser build: `localStorage["shatter.savedChats"]` = `{ [sessionId]: SavedChat[] }`; desktop: `<save location>/<slug>/saved-chats.json`. Dev door (`?fake` or `?fakeVpn=1`, shared `__shatterFake`): `chatHelper = { available: boolean, requests: { node, kind, chatRef }[] }`.
- Main process (`SHATTER_E2E=1` only): env `SHATTER_FAKE_CHAT_HELPER` = a log file path (fake helper, one JSON line per request) or `off` (no helper).
- Contracts (units): `src/native/savedChat.ts`, `src/native/helper/chat.ts`, `getSavedChats` / `saveSavedChats` in `src/native/host/storage.ts`; headers of their `*.test.ts` files.

## Fields added in S13 (still version 1; written by Lydia before the code)

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `builds` | `{ online: boolean, apps: { name: string, status: string, running: boolean, web: boolean }[] }` | `{ online: false, apps: [] }` | The Project Iron builds section's last launcher answer (`GET /status`), apps in launcher order. |

Main process (`SHATTER_E2E=1` only): `globalThis.__shatterMain.buildsBase: string | null`, the launcher base main uses (`http://127.0.0.1:4400`, or `SHATTER_IRON_DEMO_URL` when it is a loopback http URL, else `null` = refused). Selectors, the `?fake` door `__shatterFake.builds` and the main-process API: `../tickets/S13-CONTRACT.md`.

## Fields added in S14 (still version 1; written by Lydia before the code)

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `viewer.frame` | `"phone" \| "tablet" \| "fit"` | `"fit"` | The device frame of the active web view (S14): `"phone"` or `"tablet"` when that frame is chosen for the app shown, else `"fit"`. Always present; `"fit"` when no view is open and for a VNC view (VNC has no device frame). Older exact `viewer` checks list `frame: "fit"`. Selectors and details: `../tickets/S14-CONTRACT.md`. |

## Fields added in S16 (still version 1; written by Lydia before the code)

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `frag` | `{ threadKey: string \| null, label: string \| null, threads: string[] }` | absent | Frag's sidebar thread. Present only when `window.fragHost` exists (the desktop app); absent in the browser build and in jsdom, so exact `state()` checks there are unchanged. `threadKey` is the key of the thread in front: the app key (S14 `appKey`, e.g. `http://localhost:4401/hoard`) for a web view, else the session id; `null` with no session in front. `label` is the capture label of the view in front (`Shatter · <app>` for a Builds demo app on host `localhost`, else `Shatter · <node>:<port>` or `Shatter · <session>`); `null` when no view is open. `threads` lists the keys of all kept threads, in any order. Threads are in memory and end with the window. Details: `../tickets/S16-CONTRACT.md` section 3. |

## Fields added in S6 (still version 1)

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `frag.route` | `"netting" \| "claude" \| "off" \| null` | `null` | The Frag engine's last status answer (the AI rule): `"netting"` = Netting core answers, `"claude"` = no Netting host reachable and Claude Code is signed in on this PC, `"off"` = neither. `null` = no answer yet, or the last status call failed (unknown = AI hidden). Asked at start, after a Settings → Frag save and every 30 s while the right sidebar is shown. Present only with `frag` (desktop app). Details: `../tickets/S6-CONTRACT.md` section 3. |

## Fields added in S2 (still version 1; written by the Coder from Lydia's contract)

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `viewer.kind` | `"collide"` | absent | Present only while a Collide tab is the view of the session in front (it replaced any web or VNC view of that session). Absent otherwise, so every older exact `viewer` check is unchanged. With it: `viewer.mode` `"control"`, `viewer.shortcut` `null`, `viewer.stale` `false`, `viewer.frame` `"fit"`. |
| `viewer.collide` | `{ name: string, file: string, format: "collide" \| "markdown" \| "png", dirty: boolean, shapes: number, text: string \| null }` | absent | The Collide tab in front: `file` its path (browser `?fake`: `fake/<clipId>/<name>`, a dropped file `fake/dropped/<name>`), `name` its base name, `format` as opened or saved (a PNG snip becomes `source.collide`, `"collide"`, after its first Save), `dirty` Collide's unsaved flag, `shapes` the items of the snip document (a PNG snip: its `annotations.json` shapes) or of the Markdown page, `text` the Markdown text (`null` for a snip). |

Frag (desktop): a Collide tab's thread key is `collide:<file name>` (kept like an app key: a session delete never drops it); its label is `Shatter · <file name>`; the capture element is `[data-testid="collide-area"][data-frag-capture="collide"]`. Dev door (`?fake`, shared `__shatterFake`): `collideFiles = { put(clipId, name, base64), read(file) -> base64 | null, writes() -> string[] }`. Contract: `../tickets/S2-CONTRACT.md`.
