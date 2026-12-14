<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Distill test hooks

Read-only hooks for the acceptance tests and the reference harness. They change nothing in the app.

## `window.__distill.state()` (page, version 1, T1)

`src/shell/refState.ts`, installed by `src/start.tsx` in every build (dev, preview, `dist-web/`, the Electron window). `window.__distill` is a frozen, non-writable object whose only own key is `state`. Each call returns a fresh plain object (its `columns` and `tabs` too); changing it never changes the app. Later tasks add fields and keep these.

| Field | Type | T1 value |
| --- | --- | --- |
| `version` | `1` | `1` |
| `platform` | `"desktop" \| "web"` | `"desktop"` when the preload bridge `window.distill` is there (Electron); `"web"` for `web.html` and for `index.html` in a plain browser |
| `theme` | `"system" \| "light" \| "dark" \| "aura"` | the saved pref `distill.theme` (localStorage), default `"system"` (A, ISSUES 5) |
| `aura` | one of the 14 Aura grounds (`src/shell/prefs.ts`) | the saved pref `distill.aura`, default `"sage"` (A, ISSUES 5) |
| `accent` | `#RRGGBB`, upper case | `"#5C7474"` (`--distill-accent` in `src/shell/shell.css`; `--accent` on `<html>` in every theme) |
| `columns` | `{ left, right }`, each `"expanded" \| "collapsed"` | both `"expanded"` at start; follows `collapse-left` / `collapse-right` (in memory only) |
| `tabs` | `{ id, path, title, dirty, view }[]` | `[]` at start. T5: one entry per open tab, in tab order. `id` opaque, unique among open tabs; `path` library-relative with `/`, `null` until the note is first saved; `title` the note's title (T2 `titleOf`, "Untitled" for an empty new note); `dirty` from the first change until its save has landed; `view` `"live"` or `"source"` (per tab). Read live from the editor's workspace (`src/editor/workspace.ts`), so a keystroke's `dirty` is there before React re-renders |
| `activeTab` | `string \| null` | `null`; T5: the `id` of the active tab, `null` when none is open |
| `lastSavedAt` | `string \| null` | T5: ISO 8601 UTC of the last successful save of any note this session; `null` before the first |
| `syncState` | `"no-host"` | `"no-host"` (T1 has no Netting connection) |
| `libraries` | `{ id, name, scope, isObsidianVault, reachable, status? }[]` | T3: the libraries in `<userData>/libraries.json`. T14 round 2: `status` (`"online" \| "offline" \| "unauthorized"`) only on a Shared library with a host configured; absent on Local libraries and with no host (T3's shape). `"offline"` (not reachable) until a slow host's first probe answers |
| `sidebar` | `{ selected, expanded, recent, pinned }` | T4 (`src/sidebar/sidebar.ts`, read live): keys `<libraryId>:<path>`, a library root `<libraryId>:`, the groups `group:local` / `group:shared`. `selected` the last item clicked or created in the sidebar, or `null`; `expanded` what is open (groups and libraries start open; at a device's first view a library's top-level folders too); `recent` newest first, at most 20; `pinned` in pin order. Remembered per device in the page's `localStorage` key `distill.sidebar` |

| `index` | `{ notes, links, unresolved, tags }` | T6 (`src/index/appIndex.ts`, read live): `countsAcross` over the reachable libraries in list order (`src/index/links.ts`). `notes` = indexed notes; `links` = note links (attachment links, code and web links left out); `unresolved` = links found in no reachable library (T4's cross-library fallback applied); `tags` = lower-case tag -> number of notes with that tag exactly as written (front matter and inline, once per note), the libraries added. Counts only; a fresh plain object on every call; `{ notes: 0, links: 0, unresolved: 0, tags: {} }` before anything is indexed. The index is a cache: built from `libraries().notes` + `store.read` (never `store.list`, never a write), kept current from the watcher, the app's own saves and renames, and the 4 s libraries poll |
| `search` | `{ query, filters, results, indexedNotes, lastBuildMs, source }` | T7 (`src/search/service.ts`, read live; test/T7-CONTRACT.md): `query` = the Search panel's text (`""` when none); `filters` = exactly `{ scope: "all" \| "local" \| "shared", library, folder, tag, updatedFrom, updatedTo }` (each `string \| null`; `tag` without `#`, lower case; `folder` without a trailing `/`); `results` = notes the panel's search matches (not the number drawn; `0` with no query and no filter); `indexedNotes` = notes in the full-text index (reachable libraries plus the kept notes of an unreachable Shared library); `lastBuildMs` = ms of the last full build or cache load (`null` before the first); `source` = `"cache"` (started from `<userData>/search-index/index.json`, then brought up to date from the files) or `"files"` (built from the files: no cache, damaged, another version, no bridge member), `null` before the first. A fresh plain object on every call |

| `sync` | `{ state, queued, conflicts }` | T8: the main process's sync snapshot (`src/sync/types.ts` `SyncSnapshot`): `state` `"no-host" \| "online" \| "syncing" \| "offline" \| "conflict"` (no Shared library or no host; else the host cannot be reached; else an open conflict; else a drain or the first probe under way; else online), `queued` = queued writes not held by a conflict, `conflicts` = `{ library, path, mineRev, theirsRev, theirsPC, detectedAt }[]`. Without a `sync` member in the bridge (web build, the browser tests' other fake bridges): `{ state: syncState, queued: 0, conflicts: [] }` |

| `settings` | `{ defaultScope, netting: { host, paired }, claudeConnection: { enabled, keySet }, editor, pen, theme }` | T14 (`src/settings/controller.ts`, read live): the saved settings of this device without `version`; `netting.paired` is always `false` (pairing is a stub); `keySet` only says whether a Claude key is in the OS credential store; never a secret. Without a `settings` member in the bridge: the defaults, with the theme from the T1 prefs, `keySet: false` |
| `settingsNotice` | `string \| null` | T14: the notice of the settings load (a bad `settings.json` was moved to `settings.bad.json`, `-2`, `-3` …) until it is dismissed; else `null`. Review r1 must-fix 1: a load that did not read the real file (a read error, a bad file that could not be moved, no answer in 4 s, a refused call) says so here, and Settings is read-only (`settings-readonly`, `settings-retry`) until a later load reads it |
| `statusBar` | `string` | T14 (`src/shell/statusBar.ts` `statusBarText`, read live): the status bar's items joined by `" · "`: scope badge, `<library>/<path>` (or "Not saved yet" / "No note open"), a save error, `Saved HH:MM`, `N words`, and `Syncing…` / `Offline, n queued` while syncing or offline; the right-hand `Distill <version>` is not in it |
| `integrations` | `{ agent, host, clips }` | T9 (`src/integrations/controller.ts`, read live): `agent` / `host` = what `platform.integrations.status()` last answered (asked at start and every 4 s; both `false` with no `integrations` bridge member and on web); `clips` = the clip cards the Jolt clipboard section lists now (0 while it is collapsed or there is no host). Never a clip's text, never a secret |

T14: `theme` and `aura` follow the saved settings when the bridge has `settings` (the file is the source; `localStorage` `distill.theme` / `distill.aura` stay as a mirror). The `sync-pill` has `data-state` (the snapshot's `state`), a first child `sync-pill-dot`, and is a `<button>` while in `conflict` (it opens the first conflict).

T8: `tabs[i].conflict` is `true` (and only then present) while that tab's note has an open sync conflict.

`syncState` (T4): `"no-host"` with no Shared library or none with a host, `"online"` when a Shared library is online, else `"offline"` (also for "sign in again").

On the design screen the same fields come from `reference/proto-shim.js` (derived from its DOM; `accent` from the computed background of its "New page" button; `columns` from the shim's own collapse wiring).

## `globalThis.__distillMain` (Electron main process, T1)

`electron/main.cjs`. Exists only when the app is not packaged and `DISTILL_E2E=1` (set by `e2e-electron/launch.ts`); frozen; read with `electronApp.evaluate`.

| Key | Value |
| --- | --- |
| `windowIcon` | the absolute path given to `new BrowserWindow({ icon })`: `electron/icons/icon.png` (`icon.ico` on Windows) |
| `sync.killDrain({ after, phase })` | T8: arms a kill: at the `after`-th drain step (1-based, counted from process start, one step per queued write sent) and its `phase` (`"before-send"`: before the step's PUT; `"after-accept"`: after the host accepted it, before its queue entry is removed) the main process ends at once with SIGKILL (no cleanup, no flush). Implemented through `registerIpc`'s `onDrainStep` |

## The `window.distill` bridge (T5, T4)

`electron/preload.cjs` exposes `info`, `libraries`, `store.{list, read, create, write, rename}` and `watch`; T4 adds `store.{mkdir, move, delete, restore, listTrash, purge, transfer}` (test/T4-CONTRACT.md "The bridge"), `list` entries may carry `unsupported: true`, and `libraries()` reports Shared status `online | offline | no-host | unauthorized` (probed on every call; the page asks every 4 s) (test/T5-CONTRACT.md, "The bridge"). The main process handles them in `src/native/ipc.ts` over the T3 Local store, bundled to `dist-electron/native.cjs` by `pnpm build` (`vite.electron.config.ts`); every handler refuses a caller whose `event.senderFrame` URL is not the app's own page. The browser e2e and `pnpm ref` inject an in-memory bridge of the same shape (`test/t5-fake-bridge.ts`) before the app starts; `src/main.tsx` then runs the desktop platform over it.

T8 adds `sync: { state, onChange, conflict, resolve }` over the channels `distill:sync:state`, `distill:sync:subscribe` / `distill:sync:unsubscribe` (events `distill:sync-event` (subId, snapshot)), `distill:sync:conflict` (library, path) and `distill:sync:resolve` (library, path, resolution), sender-checked and zod-checked as the others. The preload has no `jolt` member: the page then answers conflicts with its in-app window (the fake Jolt of ISSUES 8). A bridge that has `jolt.resolveConflict` (the real Jolt later, or a test's fake, `test/fake-jolt/`) is used instead. The browser tests add `sync` (and optionally `jolt`) with `test/t8-fake-bridge.ts`.

T7 adds `searchCache: { load, save }` over `distill:search-cache:load` (answers the text of `<userData>/search-index/index.json`, or `null` when there is none; nothing is created) and `distill:search-cache:save` (text, a string only; written to a temp file in that folder, then renamed), sender-checked and zod-checked as the others. `platform.searchCache` answers `null` / does nothing when the bridge has no `searchCache` (the browser tests' fakes); the web stub rejects "not available on web".

The main process keeps `<userData>/cache/<libraryId>/<library-relative path>` (bytes as on the host) with `<userData>/cache/<libraryId>.json` (revisions, last writer, base texts) and `<userData>/queue/<id>.json` (one `QueuedWrite` per file).

T14 adds `settings: { load, save }` over `distill:settings:load` () and `distill:settings:save` (`{ settings, claudeKey? }`, strict; a key is a string to set it or `null` to remove it, absent keeps it), and `libraryAdmin: { list, add, remove, rename, pick }` over `distill:libraries:list`, `:add` (`{ name, root, scope }`, strict), `:remove` (id), `:rename` (id, name) and `:pick` (the OS folder dialog), sender-checked and zod-checked as the others. A refused Save is a value `{ ok: false, errors: [{ field, message }] }`. `<userData>/settings.json` holds exactly the settings (`src/settings/schema.ts`, strict); the Claude key goes only to the OS credential store (`registerIpc`'s `credentials`: Electron `safeStorage`, encrypted blobs in `<userData>/credentials.bin`); no reply, log line or file in plain text ever carries it, and `platform` refuses a reply with an unknown field.

T9 adds `integrations: { status, jolt: { pick, reveal }, apps: { open }, clips, frag: { sessions, session } }` over `distill:integrations:status` (), `:jolt-pick` (`{ types }`), `:jolt-reveal` (`{ library, path }`), `:apps-open` (`{ app: "collide", library, path }`; the answer is discarded, O12), `:clips` (limit), `:frag-sessions` () and `:frag-session` (id), sender-checked and zod-checked as the others (`src/native/integrations.ts`). The main process resolves the Agent's path (`<library root>/<path>`, the host path of a Shared library) so the page never learns a disk path; clips flagged secret are dropped there and again in `platform` (A). The browser tests add the member with `test/t9-fake-bridge.ts`.

## Environment variables (main process, unpackaged only)
- `DISTILL_E2E=1`: the main-process hook above.
- `DISTILL_DEV_URL=http://localhost:1420/`: load the shell from the Vite dev server (loopback http only).
- T4, with `DISTILL_E2E=1` only: `DISTILL_NETTING_URL` (loopback, e.g. the fake Netting server's `http://127.0.0.1:<port>/v1`) and `DISTILL_NETTING_TOKEN` give Shared libraries their host. Without them every Shared library is `no-host`. The token stays in the main process's memory.
- T8, with `DISTILL_E2E=1` only: `DISTILL_PC_NAME` (letters, digits, space, `.`, `_`, `-`; at most 64): this PC's device name for the run, sent as `X-Distill-PC` on every request. Otherwise the OS host name.
- T9, with `DISTILL_E2E=1` only: `DISTILL_AGENT_URL` (loopback http(s), e.g. the fake Agent's `http://127.0.0.1:<port>/api/v1`) and `DISTILL_AGENT_TOKEN`: the Netting Agent for Jolt's picker and reveal and Collide's open. Without them there is no Agent (Insert file, Send to Collide and a folder's Reveal in Jolt are off). The token stays in the main process's memory.
- T14, with `DISTILL_E2E=1` only: `DISTILL_FAKE_CREDENTIALS_FILE` (an absolute path, outside userData): the fake OS credential store of the Electron tests, a JSON object `{ "<account>": "<secret>" }` (created on the first set, an account removed on delete) used in place of `safeStorage`. Accounts: `claude-api-key`; `netting-device-token` is reserved for the real pairing. No new `__distillMain` key.
