<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T3 contract the tests demand (Lydia)

The Coder (Hrongar) implements exactly this; the tests are the definition of done and are never edited by the Coder. Anything marked (A) is a choice the tests made where the SPEC and the prototype are silent. The prototype is `../../design/prototype/index.html` (read only); the layout rules are `../../README.md` "Prototype layout".

Tests (all written first, none can pass before T3 is built):

| File | Runs | What it checks |
| --- | --- | --- |
| `reference/specs/t3-explorer.spec.ts` (+ `reference/t3-helpers.ts`) | `pnpm ref` (prototype, then app) | tabs with own history, address bar, sidebar sections, History collapsed, pins, toolbar order, view toggle, columns, folders first, From |
| `e2e/t3-shared.spec.ts` | `pnpm e2e` (browser, T2 fakes) | From on every row, upload, download, rename, move, New folder, Delete and Restore, Cut/Copy/Paste, search, selection and Open column, Frequent (3 automatic), History (12), memory across reload, offline, phone viewport |
| `e2e/t3-live.spec.ts` | `pnpm e2e` | two browser contexts on one fake core: mkdir/rename/put/move/trash on one shows on the other within 5 s |
| `e2e/t3-conflict.spec.ts` | `pnpm e2e` | conflict window: both versions, Save as a copy, Merge (clean, with markers, disabled for binary), Overwrite (other version in Trash), Cancel |
| `e2e-electron/t3-explorer.spec.ts` | `xvfb-run -a pnpm e2e:electron` | browse, upload from disk through the bridge and Add files, pins and history across a restart, a second Electron instance on the same fakes, `resolveConflict` |
| `src/explorer/history.test.ts`, `frequent.test.ts`, `merge.test.ts` | `pnpm test` | pure logic, section 11 |
| `e2e/fakes-control.ts` (`core`, `coreClient`, `uniq`), `e2e/t3-helpers.ts`, `playwright.config.ts` (`workers: 1`) | | test helpers; the config change keeps the offline tests (which stop the core) from running beside other specs |

## 1. Test ids, roles and names (both targets)

Roles and accessible names are the prototype's own; the shim (`reference/proto-shim.js`) adds the test ids below to the prototype's DOM at runtime (never editing the prototype). `test/T3-proto-shim-additions.js.txt` is the code Lydia ran the reference spec with against the prototype (all 12 tests there pass except the one in section 13); append its code to `reference/proto-shim.js` (it wraps the base `state()` and re-freezes `window.__jolt`; the file has a `.txt` extension only so that ESLint does not lint it as app code).

| Where | What the app and the prototype both have |
| --- | --- |
| Title bar | tabs `role="tab"` inside `titlebar` with `aria-selected` (T1); each tab holds a button named **Close tab**; the + button is named **New tab** |
| Address bar | buttons **Back**, **Forward**, **Up one level**, **Refresh** (real `disabled` when there is nothing to go to; Up is disabled at the Shared root); `data-testid="address-title"` (the bold folder name; at the root `Shared · Netting`); `data-testid="address-path"` (the monospace path) whose `button`s are the scheme `netting://shared/` then one per folder, in order, the last one (the folder you are in) `disabled`; `data-testid="location-suffix"` (T2; contains `Netting` when connected, exactly `offline` when not); search box `role="textbox"` named **Search** |
| Sidebar (`col-sidebar`) | every section header `data-testid="side-section"` with `data-section` = `frequent`, `history`, `shared`, `pc`, `devices`, in that order; visible text: `Frequent`, `History`, `Shared · Netting`, `This PC…` (anything may follow), `Other devices`. A header has a toggle button named **Collapse Frequent** / **Expand History** (etc.: `Collapse` when open, `Expand` when closed; History starts closed, the others open). Every folder row `data-testid="side-row"` with `data-section` (same keys), `data-name` (the folder's name) and `data-path` (`netting://shared/<path>` for Shared). A row is a button; a click opens the folder. Rows of a closed section are absent or not visible. `sidebar-shared`, `sidebar-pc`, `sidebar-devices` (T2) stay on the section containers (app only: the prototype has no containers) |
| Pin | a button named **Pin to Frequent** (or **Unpin** when the folder is pinned) inside each folder row of Frequent, History and the Shared tree. CSS: `opacity: 0` until the row is hovered or the button focused, then `1`; **a pinned folder's button in Frequent has `opacity: 1` all the time (the orange marker)**; in the tree and in History it never does. Clicking it toggles the pin. |
| Toolbar | inside `col-files`: `role="toolbar"` named **File commands**; its buttons in DOM order: `New ▾` (name starts with `New`), **Add files**, **Cut**, **Copy**, **Paste**, **Rename**, **Share to Netting**, **Delete**, **Sort**, **List**, **Grid**, **See more** (the ••• button; its text is •••). One line (tops within 8 px). **List** / **Grid** carry `aria-pressed` and are the only two buttons of a `role="group"` named **View** |
| List view | `col-files` holds a `<table>`: `<th>` (role columnheader) texts `Name`, `Date modified`, `Type`, `Size`, `From`, `Status` in that order (a sort arrow `▲`/`▼` may follow the text); `<tbody>` `<tr>` with six `<td>`; the Name cell's text is exactly the file or folder name; a folder row's Type cell is exactly `File folder`; a file row's From is `<pc> · <app>`; a selected row has `aria-selected="true"`; folders first, then files, each group in the chosen sort order |
| Grid view | no column headers; every folder/file is a tile `data-testid="grid-item"`; a click on a folder tile opens it |
| Open column | `col-open` (T1) shows the selected file's name; button **Open in Collide to edit** |
| App only | `statusbar` (the status bar), `stale-banner`, `data-stale` on `col-files`, the dialogs of sections 4, 7 |

Row labels for From: `<device name> · <app label>`. Device name = `Device.name` from `/v1/devices` (`pc-1`, never the id `dev-1`). App labels (A): `collide` Collide, `shatter` Shatter, `frag` Frag, `jolt` Jolt, `hoard` Hoard, `claude-app` Claude, `chatgpt-app` ChatGPT, `claude-code` Claude Code, `other-app` Other app. Folder rows may show their From in the same form or leave it empty (the prototype leaves it empty).

## 2. `window.__jolt.state()` (additions to HOOK.md; `version` stays 1)

| Field | Type | Meaning |
| --- | --- | --- |
| `activePath` | string | the folder in the tab in front: `netting://shared/` plus the folder path without its leading slash (`netting://shared/` is the root, `netting://shared/Projects/Jolt`). **Changes only when that folder's list is on screen** (tests read the list right after). Folder names are never URL-encoded |
| `selection` | `string[]` | names of the selected rows, in list order |
| `view` | `"list" \| "grid"` | |
| `frequent` | `{ name, path, pinned }[]` | the Frequent rows in order: pinned ones first (pin order), then at most 3 automatic ones; `path` as `activePath` |
| `history` | `{ name, path }[]` | the opened folders, newest first, at most 12, no folder twice. App: always the full list. (Prototype shim: read from the History rows, so empty while History is collapsed) |
| `tabs` | `{ id, title, path, back?, forward? }[]` | T1; the app adds `back` / `forward`: that tab's history as `activePath`-style strings, oldest first in `back`, nearest last in both (not tested in Run 1, useful for the Coder's own tests) |
| `activeTab` | number | T1: the index in `tabs` of the tab in front |

## 3. Browsing (README "Prototype layout")

- First start: one tab (Shared root). **+** opens a new tab on the Shared root with an empty history and brings it to the front. Closing the last tab leaves one new tab on the root (as the prototype). The tab in front after a close: as `closeTab` in section 11. A click on a tab anywhere except its ✕ brings it to the front. Tabs are not remembered across a restart (A).
- Back/Forward are per tab (section 11 `history.ts`). **Back and Forward do not count as opening a folder** (no History/Frequent change); clicking a folder (list, tile, tree, Frequent, History, address segment) and Up **do**. Opening the root does not (it has no name to list).
- A click on a folder row opens it. A click on a file selects it and fills Open; it never changes History or Frequent (folders only).
- Sidebar: Frequent = pinned folders (pin order) then up to 3 automatic ones by open count (section 11); History = the last 12 opened folders; Shared · Netting = a tree of the Shared folders (chevron expands; top-level folders visible at first); This PC and Other devices are placeholders until T4 (T2's `sidebar-pc`/`sidebar-devices`, a row of text each is fine).
- **Memory** (pins, open counts, history): Electron keeps it in the user-data folder (A: `explorer.json`, written within 1 s of each change and on quit; read with `parseMemory`); the browser build in `localStorage` key `jolt.explorer` (A). Tested: browser reload and an Electron restart both keep pins and history.
- Sizes (README): Frequent adds up to 3 automatic folders; History keeps 12.

## 4. Writing (browser build through the fake Agent's `/v1/core/*` relay, Electron through the main process)

- **New ▾** opens a `role="menu"` with exactly the items **Folder**, **Markdown file**, **Snip** (a placeholder toast), in that order. **Folder** (and **Markdown file**) shows a `role="textbox"` named **Name** (inline row or dialog), pre-filled (`New folder` / `Untitled.md`), `Enter` commits, `Escape` cancels. The folder is created with `POST /v1/fs/mkdir`.
- **Rename** (one selected item only; disabled for none or several) shows the same **Name** box pre-filled with the current name; commit = `POST /v1/fs/move`. A name that is taken (core 409 `exists`) leaves everything as it was and shows a `role="alert"` whose text contains `already exists`.
- **Add files**: a hidden `<input type="file" multiple>` clicked by the button (the tests catch Playwright's `filechooser`; `isMultiple()` must be true). Each file is `PUT /v1/fs/file?path=<folder>/<name>`; for a name that is not in the page's last listing of the folder no `ifVersion` is sent and no conflict window opens. For a name that is in the listing the PUT carries `ifVersion = Item.version` **from the page's last listing of that folder (never a fresh stat)**, which is what makes a stale version a 409 (section 7).
- **••• (See more)** opens a `role="menu"` with items **Download**, **Restore from Trash**, **Move to…** (U+2026) and whatever else (Appearance and Settings may live here too). **Download**: the selected file's bytes through an `<a download>` in the browser (the download's suggested name is the file name; Electron: the native save dialog, not tested). **Move to…** opens `role="dialog"` named `Move to…` (the test matches `/^Move to/`) with a `role="textbox"` named **Destination folder** (a Shared path such as `/Projects/Jolt`, pre-filled with the current folder; a folder picker may sit beside it) and a button **Move here**; a dialog may stay open on error, closes on success. **Restore from Trash** opens `role="dialog"` named **Trash** listing the items this app instance trashed (A: the fake core has no trash list; each entry `data-trash-id="<id from POST /v1/fs/trash>"`, shows the name, has a button **Restore**); Restore calls `POST /v1/fs/restore`; closes on `Escape`.
- **Delete** = `POST /v1/fs/trash` for the selected items; no confirmation; the row leaves the list at once. **Share to Netting** is disabled for any selected item that is in Shared (A: and, in T4, enabled for local ones).
- **Cut / Copy / Paste** (A): Cut or Copy remembers the selected items; Paste (enabled only when something is remembered) in the folder in front does `move` (Cut) or `copy` (Copy) through the core, the remembered items cleared after a Cut. Cut, Copy, Rename, Share to Netting and Delete are disabled with nothing selected; Add files and New are not.
- **Selection** (A): click selects one; Ctrl-click (Cmd on Mac) toggles; Shift-click selects the range from the last click; `selection` lists them in list order.
- **Open column**: for a selected text or Markdown file it shows the file's content as text (`GET /v1/fs/file`, this is also the merge base, section 8); an image as an `<img>`; anything else an icon with its name. Button **Open in Collide to edit** shows a `role="status"` toast with the text `Collide hookup comes in Collide's next run` (A, the ticket). The text it shows when no file is selected is the prototype's.
- **Search**: typing in the **Search** box (debounce under 1 s) lists `GET /v1/fs/search?q=` results in the same table (name match, folder rows hidden); emptying the box brings the folder back; `activePath` does not change.
- **Status bar** (`statusbar`): `N items` (`1 item`), and while something is selected `N items selected` (`1 item selected` + its size). The Netting host text of T2 stays.
- The app refreshes the folder it shows after each of its own writes, and on `Refresh`.

## 5. Offline (SPEC criterion 7, ISSUES 9)

While the Agent says `coreReachable: false` (T2: pill `unreachable`):
- `sidebar-shared` and `sidebar-devices` have `data-offline="true"` (T2), `location-suffix` reads `offline`.
- **`col-files` has `data-stale="true"`** (and `"false"` the rest of the time, including at first load); a `data-testid="stale-banner"` (visible text contains `last known`, like the prototype's "showing its last known file list") is present while stale and absent otherwise. The rows of the last list the page loaded for that folder stay, unchanged. The page caches each folder's last list in memory.
- Disabled (`disabled` on the toolbar buttons, `aria-disabled="true"` on the menu items, so a click does nothing): New, Add files, Cut, Paste, Rename, Share to Netting, Delete; ••• items Download, Move to…, Restore from Trash. **No request other than GET/HEAD/OPTIONS leaves the page** while stale, whatever is clicked or pressed (Delete key, F2).
- When the core is back the list is current again within 5 s (`data-stale="false"`, banner gone, buttons enabled).

## 6. Live updates (SPEC criterion 1; ticket item 6)

The Agent relays core `fs.changed` as `item.changed {path}` on its `/v1/events` (T2). The app, on `item.changed`, reloads the list of the folder in front when `path` is that folder, or inside it, or its parent (a create, rename, move, copy or trash of one of its entries), and the sidebar tree for that folder. The change shows within 5 s. A change in a folder that is not on screen does not touch the list in front (tested). The browser build reads `/v1/events` with fetch or `EventSource` on the `?agent=` Agent; a second instance is a second page (a second browser context) or, in Electron, a second app with `JOLT_AGENT_URL` (section 9).

## 7. Conflict window (DOM)

Opened when a PUT (Add files) answers 409 `conflict` (`ConflictSchema`: `current` is the other version), or when `resolveConflict` is called (section 8).

- `role="dialog"`, `aria-modal`, accessible name **Conflict**, in front of everything; `Escape` = Cancel.
- Two panels `data-testid="conflict-mine"` and `conflict-theirs`, each with `data-field` elements: `name` (text = the file name), `size` (readable text, **and `data-bytes="<exact byte count>"`**), `modified` (readable text, **and `data-iso="<ISO date>"`**), `from` (`<pc> · <app>`, e.g. `pc-1 · Jolt`). Mine = the file the user was saving (for Add files: the chosen file; `from` = this PC · Jolt; modified = the file's last-modified time). Theirs = the core's current version (`current`).
- For a text or Markdown file (`canMerge` ok): `data-testid="conflict-diff"`, visible, a line diff of mine against theirs showing both texts; absent for a binary file.
- Buttons, by exact name: **Save as a copy**, **Merge**, **Overwrite**, **Cancel**. **Merge** is `disabled` for a file `canMerge` refuses, and then `data-testid="conflict-merge-reason"` is visible with a text that contains `binary` (a `title`/`aria-describedby` may repeat it).
- (ISSUES 4, A) `.jolt` items show Update / Merge instead; not in Run 1's tests.

## 8. Conflict resolution and `resolveConflict`

- **baseRev** = the `Item.version` the page knew (its last listing). **Base text** (for Merge) = the content the page last loaded for that path (the Open column's read when the file was selected, kept with its version); with none, the base is the empty text (so differing sides conflict as a whole).
- **Save as a copy**: writes mine to `<name> (<this pc>).<ext>` in the same folder (`note.md` -> `note (pc-1).md`; no extension: `name (pc-1)`), a new file (no `ifVersion`); if that name exists, `(pc-1 2)`, `(pc-1 3)`… (A). The other version is untouched (still version 2). Closes the window; the list shows both.
- **Merge** (text/Markdown): `merge3(base, mine, theirs)` (section 11) written with `PUT ifVersion=<current version>`; conflict markers kept when both changed the same lines (ISSUES 4). Closes the window.
- **Overwrite**: the other version goes to Trash (`POST /v1/fs/trash` on the path; the Trash dialog then lists it, and `POST /v1/fs/restore` of that id gives it back), then mine is written to the path (a new file). Closes the window.
- **Cancel**: nothing written.
- **`resolveConflict`** (ticket item 7, contract Draft): `src/native/conflict.ts` exports `resolveConflict(request): Promise<"copy" | "merge" | "overwrite" | "cancel">`, bundled into `dist-electron/native.cjs` and exposed as `globalThis.__joltMain.resolveConflict` with `JOLT_E2E=1` (HOOK.md). `request` = `{ path: string (Shared path), baseRev: number, mine: V & { contentBase64: string }, theirs: V & { contentBase64?: string } }` with `V = { name, size, modifiedAt (ISO), sourceDevice (a device name such as "pc-1"), sourceApp (a SourceApp id) }`. It shows the Conflict window in the app's window (the data come from `request`, so `from` reads `pc-1 · Jolt`; the labels of section 1), waits for the user's click, **performs** the chosen action as in the bullets above (theirs' content, when not given, is read from the core), and resolves with the choice (`"cancel"` for Cancel/Escape, nothing written). The Add files path in the page uses the same window and actions.
- Not tested in Run 1 (needs a feature of the fakes): a **rename or move with a stale version** (the fake core's `move` has no `ifVersion`, ticket item 7 says "PUT/rename/move"). If Grant wants it, `fakeCore` needs `ifVersion` on `POST /v1/fs/move` (409 `conflict` with `current`), and Lydia adds the test.

## 9. Electron additions (`electron/main.cjs`, `preload.cjs`, `src/native/`)

- `JOLT_AGENT_URL=<http://127.0.0.1:port>` (loopback http only, unpackaged only, like `JOLT_FAKES`): the Agent client uses it; with it set the app starts **no** fakes even if `JOLT_FAKES=1` is also set, and `__joltMain.fakes` is `undefined`. Second instance for the two-instance test: launch instance 1 with `JOLT_FAKES=1`, read `__joltMain.fakes.agent.url`, launch instance 2 (its own `--user-data-dir`, which `launch.ts` gives it) with `JOLT_AGENT_URL`.
- Preload bridge `window.jolt.files.upload({ paths: string[], folder: string }): Promise<{ uploaded: string[]; failed: { path: string; error: string }[] }>`: the main process reads each file from disk and PUTs it to the Shared `folder` through the Agent (same rules as Add files for existing names); `uploaded` = the Shared paths written, in order. (Paths come from the user's own dialog or this call; the preload accepts the call only from Jolt's own page, T1 rules.)
- **Add files in Electron**: asks the main process (`dialog.showOpenDialog`, multi-select) and then does what `upload` does. With `JOLT_E2E=1`, `__joltMain.setNextPick(paths: string[])` makes the next Add files use `paths` instead of showing the dialog (HOOK.md; a function on the frozen hook object).
- `__joltMain` (HOOK.md) gains `setNextPick` and `resolveConflict`; without `JOLT_E2E=1` neither exists.

## 10. Persistence in Electron

See section 3: user-data folder, within 1 s of a change. The restart test starts the app twice on the same `--user-data-dir` (new fakes each time, same seed), so a pin or a history entry must be kept even when its folder is gone from Shared (the seed folders in the test exist anyway).

## 11. Pure modules (Vitest; the Coder puts the logic here and the UI calls it)

All immutable (inputs never changed), generic where noted.

**`src/explorer/history.ts`**: `Nav<L> = { current: L; back: L[]; forward: L[] }` (both lists: the nearest entry is last); `createNav(start)`, `navigate(nav, to, same?)` (push current on `back`, clear `forward`; no change when `same(current, to)`, default `Object.is`), `goBack`, `goForward` (no-ops at the ends), `canBack`, `canForward`. `Tabs<L> = { tabs: Nav<L>[]; active: number }`: `createTabs(start)`, `activeNav(t)`, `openTab(t, start)` (appended, active), `selectTab(t, i)` (ignores a bad index), `closeTab(t, i, fallback)` (bad index: no change; last tab: one new tab on `fallback`; else the tab in front stays in front: `min(i < active ? active - 1 : active, length - 1)`), `navigateActive(t, to, same?)`, `backActive(t)`, `forwardActive(t)`.

**`src/explorer/frequent.ts`**: `FREQUENT_AUTO_MAX = 3`, `HISTORY_MAX = 12`; `ExplorerMemory = { pins: string[]; counts: Record<string, number>; history: string[] }` (keys are folder keys; the app uses `activePath`-style paths); `emptyMemory()`, `recordOpen(m, key)` (count + 1; key to the front of `history`, no duplicate, cut to 12), `togglePin(m, key)`, `isPinned(m, key)`, `historyList(m)` (newest first), `frequentList(m): { key, pinned }[]` (pins first in pin order, then up to 3 unpinned keys with count >= 1 by count descending; equal counts: the more recently opened first (A)), `parseMemory(unknown)` (anything bad -> empty or the good part: strings only, no duplicates, positive integer counts, history cut to 12).

**`src/explorer/merge.ts`**: `merge3(base, mine, theirs, labels?: { mine?: string; theirs?: string }): { text: string; conflicts: number; clean: boolean }` — three-way line merge (diff3): changes on one side win; identical changes on both sides once; changes in different places both; overlapping or same-place different changes make a conflict block `<<<<<<< <mine label, default "mine">`, the mine lines, `=======`, the theirs lines, `>>>>>>> <theirs label, default "theirs">` (the region = the whole overlapping change region), counted in `conflicts`; line endings and the missing final newline are kept (CRLF if any input has CRLF). `canMerge(name, bytes): { ok: true } | { ok: false; reason: string }`: ok only for a known text extension (`md`, `txt`, `json`, `ts`, `js`, `csv`, `html`, `css`, `yml`, `yaml`, `xml`, `log` at least; case-insensitive) whose bytes have no NUL and are valid UTF-8; the reason contains `binary`.

## 12. What the fakes lack (Coder's `test/fakes/*`, not edited by Lydia)

Nothing is required for the tests above. Known limits the tests work around: no trash list endpoint (the Trash dialog lists this instance's trashed items; the tests read `data-trash-id` and restore through `POST /v1/fs/restore`); `PUT` stamps new files `sourceDevice dev-1`, `sourceApp jolt`; `move` has no `ifVersion` (section 8). Test-side helpers live in `e2e/fakes-control.ts` (Lydia's): `core` talks to the fake core directly on `127.0.0.1:17810`.

## 13. Expected failures and open points for Grant

- **`pnpm ref:prototype`**: besides the known theme failure (ISSUES 5), `the pinned marker shows only in Frequent: a pinned folder's row in History carries none` fails on the prototype (its History rows show the orange marker for a pinned folder; README and the ticket say Frequent only). Not skipped, not edited; ISSUES 13. The other 12 T3 reference tests pass on the prototype with `test/T3-proto-shim-additions.js.txt` merged into the shim (verified before the commit).
- Prototype facts the specs rely on: a click on a folder row opens it; Back/Forward do not count as an open; Up does; the prototype's tabs are three at start (the spec only needs one); the prototype has no multi-select, no Share-to-Netting disable and no real writes, so those are in the `e2e/` specs (app only).
- (A) summary: `explorer.json` / `jolt.explorer` memory; Cut/Copy/Paste semantics; Ctrl/Shift selection; Rename one at a time; the app labels of From; Trash dialog lists this instance's trashed items; base text = what the Open column loaded; copy name `name (pc-1).ext`; merge markers `mine`/`theirs`; tie rule in Frequent.
- Run: `pnpm test` (the three unit files), `pnpm ref` (needs the shim merge), `pnpm e2e`, `xvfb-run -a pnpm e2e:electron`. `pnpm e2e` now runs with one worker (shared fixed-port fakes).
