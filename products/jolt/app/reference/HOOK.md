<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Jolt test hooks

Read-only hooks for the acceptance tests and the reference harness. They change nothing in the app.

## `window.__jolt.state()` (page, version 1, T1)

`src/shell/refState.ts`, installed by `src/shell/Shell.tsx` in the browser build and in the Electron window. Each call returns a fresh plain object (changing it never changes the app). The hook object itself is frozen. Later tasks add fields and keep these.

| Field | Type | T1 value |
| --- | --- | --- |
| `version` | `1` | `1` |
| `theme` | `"system" \| "light" \| "dark" \| "aura"` | the saved pref `jolt.theme`, default `"aura"` |
| `aura` | one of the 14 Aura grounds (`src/shell/prefs.ts`) | the saved pref `jolt.aura`, default `"lichen"` |
| `accent` | `#RRGGBB`, upper case | the computed `--jolt-accent` on `<html>` (`#E25822`, `src/shell/shell.css`) |
| `columns` | `{ open, clipboard }`, each `"expanded" \| "collapsed"` | both `"expanded"` |
| `tabs` | `[{ id, title, path }]` | `[{ id: "tab-1", title: "Shared", path: "netting://shared/" }]` |
| `activeTab` | number: the index in `tabs` of the tab in front | `0` |
| `netting` (T2) | `"connected" \| "connecting" \| "unreachable"` | always the status pill's `data-state` (`data-testid="netting-pill"`); `"connecting"` until the first Agent answer |

| `activePath` (T3) | string | the folder in the tab in front, `netting://shared/` + its path without the leading slash (root `netting://shared/`); changes only in the render that shows that folder's list; never URL-encoded. T4: a This PC folder is `<pc>:/` + its path below the Local root (`pc-1:/Documents`, root `pc-1:/`), another device's folder `<device>:/…` (`pc-2:/Documents`); `frequent` and `history` paths use the same forms |
| `selection` (T3) | `string[]` | names of the selected rows, in list order |
| `view` (T3) | `"list" \| "grid"` | the files column's view |
| `frequent` (T3) | `{ name, path, pinned }[]` | the Frequent rows: pins (pin order), then at most 3 automatic folders by open count (`src/explorer/frequent.ts`) |
| `history` (T3) | `{ name, path }[]` | the last 12 opened folders, newest first; always the full list, also while History is collapsed |
| `keyfileLog` (T4) | `{ at, pattern, action }[]`, exactly these three keys | the key-file log of J8, oldest first: `at` ISO, `pattern` one of `".env"`, `"*.pem"`, `"*.key"`, `"id_*"`, `action` `"warned"` (one per matching file when the warning opens), `"copy-anyway"` or `"cancelled"` (one per matching file when it is answered). Never a file name, folder name, path, size or content. In memory per page load; `[]` at start |
| `clips` (T6) | `{ count, filter }`, exactly these two keys | `count`: the `clip-row`s the Clipboard panel holds after its filters (Pinned + Recent, stubs included), also while the column is collapsed or hidden (narrow window); follows live captures and deletes. `filter`: the type filter in force, `"all" \| "text" \| "images" \| "code"` (the Device and App selects are not part of it). `{ count: 0, filter: "all" }` at start |
| `pins` (T7) | `{ pinned: string[], peers: { clipId, deviceId, pulled }[] }`, exactly these keys | `pinned`: the `PinnedClip.id`s of the Pinned rows after the filters, in row order (a pin the page has just sent and the core has not yet answered is not listed); `peers`: the Other PCs rows in row order, `pulled` true after Pull. Never any content, label or preview. `clips.count` counts Pinned + Recent rows, never peer rows. `{ pinned: [], peers: [] }` at start |
| `archive` (T9b) | `null` or `{ path, kind, writable }`, exactly these keys | the `.jolt` / `.zip` the list on screen is inside (`test/T9b-CONTRACT.md` section 2): `path` its Shared path (`/dir/session.jolt`), `kind` `"app-session"` (a valid manifest with `ownerApp` `collide` or `frag`) or `"generic"` (no `ownerApp`, a plain zip, or a `.jolt` whose `manifest.json` is invalid), `writable` true for an app session only. Changes with `activePath` (only once that list is on screen); `null` outside an archive and at start. While in an archive `activePath` is `netting://shared/<dir>/<name.jolt>[/<sub>]` |

T3: each `tabs` entry also has `back` and `forward` (that tab's history as activePath strings, oldest first in `back`, the nearest last in both); a tab's `title` is its folder's name (`Shared` at the root), its `path` the tab's activePath. Test ids, roles and names of the explorer: `test/T3-CONTRACT.md` section 1 (`address-title`, `address-path`, `side-section`, `side-row`, `grid-item`, `stale-banner`, `data-stale` on `col-files`, `conflict-mine`/`conflict-theirs` with `data-field`, `conflict-diff`, `conflict-merge-reason`, `data-trash-id`).

T4: test ids, roles and names of This PC and Other devices: `test/T4-CONTRACT.md` section 1. `side-toggle` (with `aria-expanded`) inside a `side-row` that has or may have children (Shared, This PC and device rows); `side-row[data-section="pc"]` and `[data-section="devices"]` with `data-path` `<pc>:/…`; device rows carry `data-online` and `data-offline` (opposite values; `data-offline="true"` also while Netting is unreachable); `data-stale` on `col-files` and `stale-banner` also for a device that is offline; the This PC header's label is a button `This PC · <pc>` that opens `<pc>:/`; list rows and grid tiles are `draggable="true"` (every cell too); dialogs **File already exists**, **Move …**, **This looks like a key or secrets file**. The prototype shim derives the shared ones (`test/T4-proto-shim-additions.js.txt`, merged into `proto-shim.js`).

T6: the Clipboard column's test ids, roles and names are in `test/T6-CONTRACT.md` section 1 (`clip-sync`, `clip-filters`, `clip-device-filter`, `clip-app-filter`, `clip-clear`, `clip-section` with `data-section`, `clip-row` with `data-clip-id`, `data-section`, `data-kind`, `data-type`, `data-status`, `data-reason`, `aria-selected`; `clip-text`, `clip-thumb`, `clip-stub`, `clip-type`, `clip-meta` with `data-field` device/app/time, `clip-action-copy`/`-pin`/`-save`/`-delete`). The prototype shim derives the shared ones and `state().clips` from its DOM (`test/T6-proto-shim-additions.js.txt`, merged into `proto-shim.js`).

T7: Pinned, Recent and Other PCs (`test/T7-CONTRACT.md` section 1): `clip-section` `data-section` `pinned`/`recent`/`peers`; pinned `clip-row`s add `data-pin-id`, `data-offline`, `clip-pin-marker`, `clip-label`; the label field `clip-pin-label` on a selected clean Recent row; `peer-row` with `data-clip-id`, `data-device-id`, `data-pulled`, `data-offline`, `peer-meta`, `peer-type`, `peer-pull`, `peer-text` (after Pull). The prototype shim tags the prototype's pin marker (`test/T7-proto-shim-additions.js.txt`, merged into `proto-shim.js`).

T9: the Settings view (`test/T9-CONTRACT.md` section 5). Title-bar button `open-settings` (name **Settings**, next to Appearance); the view `settings` (`role="region"`, `aria-label="Settings"`) takes the place of Open, the sidebar and the files (the address bar is hidden; title bar, Clipboard column and status bar stay; the explorer, clipboard and pins keep their state); `settings-close` (**Close settings**) or Escape; cards `settings-card` with `data-section` `netting`, `device`, `clipboard`, `appearance`, `about`; one `settings-save` and `settings-status` (`role="status"`, **Saved**), a failed write in `settings-error-save` (`role="alert"`). Netting: `settings-agent-address` (the address in use), `settings-error-agent`, `settings-core-address` (read-only textbox, `—` while the Agent does not answer), `settings-netting-status` (`data-state` = the pill's). Device: `settings-enrolled` (`data-enrolled`), `settings-enrol-code` (only while not enrolled), `enrol-new-code`. Clipboard: `settings-history-size`, `settings-error-history`, `settings-size-limit`, `settings-error-size`, `denylist-list`, `denylist-item` (`data-name`, `data-default`), `denylist-remove` (**Remove <name>**), `denylist-input` (**App to ignore**), `denylist-add`, `settings-error-denylist`. About: `settings-version`, `settings-licence-app`, `settings-licence-kit`. `state()` gets no new field; the enrolment code is in none of the hooks.

T2 test ids: `netting-pill` (status bar; text and `data-state` the state), `sidebar-shared`, `sidebar-pc`, `sidebar-devices` (sidebar sections; `data-offline="true"` on Shared and Other devices while unreachable, else `"false"`; T4: greyed by `opacity`, no longer `aria-disabled`, so their rows still take a drop and answer it with the offline alert), `location-suffix` (address bar: `Netting`, or `offline` while unreachable). The prototype shim reports no `netting` (the prototype has no Netting state).

On the prototype the same fields come from `reference/proto-shim.js`, which reads the prototype's DOM (`SPECS.md`). The prototype has no Aura grounds: there `theme` is its `data-theme` (`"system"` when unset) and `aura` is `""` (ISSUES 5).

## Prefs (localStorage)

`jolt.theme` (`system | light | dark | aura`) and `jolt.aura` (a ground). The shell reads them on start; Appearance (title bar, a button named "Appearance" opening the dialog "Appearance": System, Light, Dark, Aura and the ground swatches) writes them. A bad value is the default.

## `globalThis.__joltMain` (Electron main process, T1)

Only when the app is not packaged and was started with `JOLT_E2E=1` (`e2e-electron/launch.ts`; `testHookEnabled` in `src/native/shell.ts`). Read through `electronApp.evaluate`. Frozen.

| Field | What |
| --- | --- |
| `tray` | the app's `Tray` |
| `trayToolTip` | the text given to `tray.setToolTip` (`"Jolt"`) |
| `trayIcon` | the absolute path given to `new Tray(...)` (`electron/icons/icon.png`; `icon.ico` on Windows) |
| `windowIcon` | the absolute path given to `new BrowserWindow({ icon })` (`electron/icons/icon.png`) |

With `JOLT_FAKES=1` as well (T2), `fakes`: `{ core, agent }`, the very controllers returned by `start()` of `test/fakes/fakeCore.ts` and `fakeAgent.ts` (`url`, `port`, `stop()`, `start()`; core `setOnline(deviceId, online)`, `peerClip`, `maskedPeerClip`; Agent `capture(clip, blob?)`, `localRoot`, `dataDir`). No `fakes` field without `JOLT_FAKES=1`.

T3, with `JOLT_E2E=1` (and without `JOLT_FAKES`, too):

| Field | What |
| --- | --- |
| `setNextPick(paths: string[])` | the next Add files, Add photos or Add snip (T9b) uses these absolute paths instead of the native open dialog (`src/native/files.ts`; checked like dialog paths; Add photos / Add snip take image files only (png, jpg, jpeg, gif, webp, bmp, at most 50 MB each), Add snip one) |
| `resolveConflict(request)` | `src/native/conflict.ts` `createResolveConflict`: shows the Conflict window in Jolt's window with the request's data, performs the choice through the Agent and resolves with `"copy" \| "merge" \| "overwrite" \| "cancel"` (`request` in `test/T3-CONTRACT.md` section 8) |

T6, with `JOLT_E2E=1` (`src/native/clipboard.ts`, `electron/main.cjs`):

| Field | What |
| --- | --- |
| `lastClipboardWrite()` | `null` until a Copy; then a copy of what the main process last handed to Electron's clipboard: `{ kind: "text", text }` or `{ kind: "image", mime: "image/png", base64 }` (the base64 of the PNG bytes written) |
| `clipboardIpcLog()` | a copy of the log of every reply to a `jolt:clipboard-*` invoke and every `jolt:clipboard-changed` message sent to the page: `{ channel, json }[]`, `json` = `JSON.stringify` of exactly what crossed. Recorded only with `JOLT_E2E=1` |

T4, with `JOLT_E2E=1` (`src/native/keyfileLog.ts`, `electron/main.cjs`):

| Field | What |
| --- | --- |
| `keyfileLog()` | a copy of the main process's key-file log: the same `{ at, pattern, action }[]` entries as the page's `state().keyfileLog` (the page reports each one over `jolt:keyfile-report`; the main process keeps only those three keys, a known pattern and action). Never a name, a path or content |

With `JOLT_AGENT_URL` set, no fakes start, so there is no `fakes` field.

## `JOLT_AGENT_URL` (T3)

Unpackaged only (`agentUrlFromEnv` in `src/native/shell.ts`), loopback `http` only: the main process's Agent client and Shared calls use this Agent, and no fakes start even with `JOLT_FAKES=1`. T9: it (or the fakes' Agent) is the address in use at start, over the saved Settings address, and is never written to settings.json; saving another address in Settings switches every main-process Agent caller to it (`src/native/settingsMain.ts`). A second Jolt instance joins the first one's fakes this way (`e2e-electron/t3-explorer.spec.ts`).

## Explorer memory (T3)

Pins, open counts and History: Electron `explorer.json` in the user-data folder (written by the main process on every change the page sends; read before the first render); the browser build `localStorage` key `jolt.explorer`. Both read through `parseMemory` (`src/explorer/frequent.ts`). Folder tabs are not remembered (A).

## `JOLT_FAKES` (T2)

Unpackaged only (`fakesEnabled` in `src/native/shell.ts`): the main process requires `dist-electron/fakes.cjs` (built from `test/fakes/index.ts`; `package.json` `build.files` leaves it out of every packaged app), starts the fake core and the fake Agent on free ports of 127.0.0.1 and points its Agent client at the fake Agent. Without it the Agent client uses the saved Settings address (T9), default `http://127.0.0.1:3800` (A, ISSUES 2). T9: these fakes start with no seed pin (ISSUES 24).

## Settings (T9)

Electron: `settings.json` in the user-data folder holds exactly `{ agentAddress, historyMax, maxMb }` (`src/native/settings.ts` `readSettings`; written with the defaults at the first start; a corrupt file reads as the defaults and is left until the next Save), never a code, token or key, never the denylist. The browser build: the same three fields in `localStorage` `jolt.settings`, written by Save only. The fake Agent (`test/fakes/fakeAgent.ts`): `status.enrolled`, `status.coreAddress`, `GET/POST /v1/enrol/code`, `POST /v1/enrol/test/enrolled {enrolled}`, `GET/PUT/DELETE /v1/settings/clips` (enforced only after the first PUT, each drop a `clip.deleted`).

## Browser build: `?agent=` / `VITE_JOLT_AGENT` (T2)

With no `window.jolt.netting`, the page runs the Agent client itself against `?agent=<url>` (e.g. `/?agent=http%3A%2F%2F127.0.0.1%3A17811`), else the saved Settings address (`localStorage` `jolt.settings`, T9), else `VITE_JOLT_AGENT`, else `http://127.0.0.1:3800`. Loopback `http` only.

## `JOLT_DEV_URL`

Unpackaged only: the main window loads this address (plain `http` on `localhost` or `127.0.0.1`) instead of `jolt://app/`. `pnpm electron:dev` sets it.
