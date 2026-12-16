# Jolt — Feature Spec (Run 1)

2026-12-11 · Planner (Irileth) from Grant's planning chat 2026-12-11. Updated 2026-12-12: J1–J12 answered by Grant (table at the end); 2026-12-12 decisions folded in. Decided items are marked **Decided**. Lines marked (A) are engineering assumptions. Everything else is **Draft (not yet approved by Grant)**. Placeholders: Netting host `[netting-host]`, PCs `[pc-1]`, `[pc-2]`, `[pc-3]`, ports `[core-port]`, `[agent-port]`.

## Goal

Jolt is the file explorer for the Netting ecosystem, similar to OneDrive. It keeps **Local** files (on this PC) apart from **Shared** files (Netting storage), and it holds the clipboard history for every PC. It is the one shared store behind Collide's Recent, Shatter's clipboard and Frag's Add photo, so copy and paste between computers and apps goes through Jolt.

**Decided (Grant 2026-12-11)**

- Jolt is a standalone app, and any ecosystem app can open it.
- Local and Shared are kept separate. Shared means Netting storage.
- Jolt owns all clipboard history and sync. The **Netting Agent** on each PC captures clips locally and applies the password/key filter. **Netting core** stores pinned clips.
- ~~Jolt does nothing without Netting. It has no offline mode.~~ Replaced by J2 (Grant 2026-12-12): with Netting unreachable, This PC and this PC's clip history stay usable; Shared, pins and other devices are greyed and show their last-known lists, marked offline.
- Stack is the same as Collide (Electron + React + Vite, not Next.js).
- Licence: AGPLv3 with dual licensing (the commercial licence comes only from Grant). Netting's Agent, SDK and API are Apache-2.0, so the client kit that apps use to call Jolt is Apache-2.0 too (A, follows from the Netting licensing decision). That lets proprietary Shatter call Jolt without linking AGPL code.
- Icon: flame `#E25822`, speckle pixel art radiating from the bottom edge. Like the other apps, it comes as a white-on-colour set plus a black-on-transparent set.

## Terms

| Term | Meaning |
| --- | --- |
| Netting core | The always-on Linux server on `[netting-host]`, reached over the Headscale tailnet. Holds Shared files and pinned clips. |
| Netting Agent | The background service on each PC. It captures clips, runs the filter, keeps this PC's clip history and indexes Local roots. It brokers every local call between apps and Jolt. |
| Local | **This PC: the whole PC** (J1, Grant 2026-12-12), minus the protected folders (Security). Other PCs see a device's folders under Other devices only through its Agent; nothing is copied to Shared unless the user does it. |
| Shared | Files in Netting storage. Every PC sees them. |
| Clip | One clipboard capture on one PC. It stays in that PC's Agent history. |
| Pinned clip | A clip saved to Netting core. Every PC sees it, and it survives the history limit. |
| Peer pull | Fetching an unpinned clip from another PC's Agent, relayed through Netting core. **Decided (J4, Grant 2026-12-12):** other PCs list this PC's unpinned clips and fetch them on demand with **Pull**. |
| Host app | An app that opens Jolt: Collide, Shatter, Frag, and Hoard later. |
| Picker | Jolt's modal window that a host app opens to get a file or clip back. |

## Success criteria (Run 1)

Times and limits are carried over from Shatter START where it already set them. New numbers are marked Draft.

1. Shared files can be browsed, uploaded, downloaded, renamed, moved and deleted (to Trash) from any PC. A change made on one PC shows on the others within 5 s.
2. Local and Shared appear side by side. Dragging from Local to Shared copies the file to Netting, and dragging from Shared to Local downloads it. Each takes 1 action.
3. A copy on any PC shows in that PC's Clipboard panel within 1 s (Draft). It shows on another PC's panel within 2 s, either through peer pull or pinning (Shatter criterion 6).
4. A clip that Windows marks private, or that the filter flags as a password, key or token, is never stored in plain text, synced, pinned or returned to a host app.
5. A host app opens the picker, the user picks a file or clip, and the host has it in 2 clicks or fewer after the picker opens.
6. Collide's Recent, Shatter's clipboard sidebar and Frag's Add photo all read the same Jolt data through one documented contract and the Apache-2.0 client kit. In Run 1 this is proven with a reference test host; the real hookups go in each app's next run (J10, Grant 2026-12-12).
7. If Netting is unreachable, This PC and this PC's clips keep working, Shared and other devices are greyed with an "offline" location suffix (J2), and stale Shared data is never shown as current.
8. Every item and clip shows its source device and source app.

## Screens and layout

Jolt uses the Collide shell, with a header, a left sidebar, a viewing area and a right sidebar. Tokens are imported read-only from `../collide/design-system/` (A, same pattern as Shatter). Default theme: **Aura Lichen**, same as Shatter (J12, Grant 2026-12-12), with the flame accent `#E25822`.

> **Layout source (Grant 2026-12-11 to 2026-12-12):** the build follows the prototype `design/prototype/index.html` and the "Prototype layout" rules in `README.md` (path tabs, Shatter-style address bar, columns Open | folder sidebar | files | Clipboard, sidebar Frequent / History / Shared / This PC / Other devices). Screens 1 and 2 below are the first-pass sketches and are **superseded** where they differ; screen 3's content rules and screen 4 (Picker, not redlined yet) still apply.

### 1. Main explorer (superseded by the prototype)

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ [flame] Jolt   [Search Local + Shared + Clips]     ● Netting: connected   ⚙   │
├──────────────┬───────────────────────────────────────────┬────────────────────┤
│ LOCAL        │ Shared › Projects › Conveyor               │ DETAILS            │
│  This PC     │ ┌──────────────────────────────────────┐   │ preview            │
│   Documents  │ │ Name          Kind  Size  Modified   │   │ name, size, kind   │
│   Desktop    │ │ hmi-snip.png  img   212k  2m [pc-2]  │   │ source: [pc-2]     │
│ SHARED       │ │ notes.md      md    4k    1h [pc-1]  │   │   app: collide     │
│  Netting     │ └──────────────────────────────────────┘   │ Open in…  ▸        │
│   Projects   │  New folder · Upload · Download · Rename   │ Copy to Local      │
│   Trash      │  · Move · Delete · Split view              │ Copy path          │
│ CLIPBOARD    │                                            │                    │
│  History     │                                            │                    │
│  Pinned      │                                            │                    │
│ DEVICES      │                                            │                    │
│  ● [pc-1]    │                                            │                    │
│  ○ [pc-3]    │                                            │                    │
├──────────────┴───────────────────────────────────────────┴────────────────────┤
│ Status: 3 PCs · Shared used 1.2 GB / [quota] · last sync 2 s ago               │
└───────────────────────────────────────────────────────────────────────────────┘
```

- **Header:** Jolt mark (inline SVG, `currentColor`), global search, Netting status pill (connected / connecting / unreachable), Settings.
- **Left sidebar:** Local roots, Shared tree, Clipboard (History, Pinned), Devices with online marks.
- **Viewing area:** breadcrumb, list and grid toggle, toolbar. Every row carries a **Local** or **Shared** badge.
- **Right sidebar:** details and preview (image, Markdown, text, PDF first page). It collapses.

### 2. Local / Shared split (superseded: the prototype uses one file area with This PC and Shared in the sidebar; copy across is drag between sidebar folders and the file area)

```
┌──────────────── LOCAL · This PC ─────────────┬──────────────── SHARED · Netting ─────────────┐
│ Documents › Collide › Markups                │ Projects › Conveyor                           │
│ 2026-12-11_hmi/            folder            │ hmi-snip.png                                  │
│ export.png                 212k   ── drag ─▶ │ notes.md                                      │
│                                     ◀─ drag ─│                                               │
└──────────────────────────────────────────────┴───────────────────────────────────────────────┘
  Copy to Shared ▶          ◀ Download to Local          (Move = Shift+drag, asks first)
```

- Drag across copies by default. Shift+drag moves, and a move always asks before it removes the original (A).
- Within one side, drag moves, the same as Windows Explorer.
- A name clash asks: Keep both · Replace · Skip (A).

### 3. Clipboard history panel

```
┌ CLIPBOARD ────────────────────────────── Filter: All PCs ▾  All apps ▾  All types ▾ ┐
│ PINNED (Netting, every PC)                                                          │
│  📌 "Pump curve notes…"     md    [pc-1] · claude-app   2h     Copy · Unpin · Open  │
│ HISTORY                                                                             │
│  "SELECT * FROM jobs…"      text  this PC · other-app   now    Copy · Pin           │
│  [image 640×480]            image [pc-2] · collide      1m     Copy · Pin · Save    │
│  ▒▒▒▒ Blocked: looks like a key   this PC · other-app   3m     Delete               │
│  Pull from [pc-3] ▸                                                                 │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

- Newest first. A filter row narrows by device, app and type.
- **Pin** sends the clip to Netting core. **Save** turns a clip into a Shared file.
- A blocked clip shows only a stub with its reason, never its content. **Decided (J7):** the stub row is kept ("Blocked: looks like a key", time, PC, app); it can only be deleted.
- **Decided (J4):** other PCs' unpinned clips are listed with their source PC and fetched with **Pull**; the content is not copied until Pull.

### 4. Picker (opened by host apps) (superseded by Grant 2026-12-14: no separate picker window; host apps open the full Jolt app, which offers Open in <host>. See README "Open from another app" and prototype screen 3.)

```
┌ Jolt — choose for Frag: Add photo ─────────────────────────────────┐
│ Recent │ Clipboard │ Local │ Shared            [search]            │
│ ┌────┐ ┌────┐ ┌────┐ ┌────┐                                        │
│ │img │ │img │ │img │ │img │   only accepted types are shown         │
│ └────┘ └────┘ └────┘ └────┘   (here: image/*)                      │
│ hmi-snip.png · Shared · [pc-2] · collide                            │
│                                         Cancel   Select (Enter)    │
└────────────────────────────────────────────────────────────────────┘
```

- It is a separate always-on-top Jolt window. The title names the host app and its purpose.
- Its tabs are limited to what the host allows (`sources`), and its items to what the host accepts (`accept`).
- The **Save** variant ("Save to Jolt") has the same layout with a name field and Local/Shared destination buttons. It is how Collide saves a snip to Shared and how Shatter pins.
- Esc cancels and sends `{ status: "cancelled" }` back to the host.

## Stack (from Collide)

Electron 33, React 18, Vite, TypeScript strict, Vitest, Playwright, electron-builder, pnpm. The app goes in `products/jolt/app/` and is copied from the Collide shell (`src/shell`, `src/ds`, `electron/`, configs), then renamed. Main-process logic lives in `src/native/` with adapters passed in, never imported, and fakes in tests (same as Collide and Shatter). Data is checked with zod at every boundary (A, already a Collide dependency). No dependency beyond Collide's without Planner approval in `PLAN.md`.

| Package | Path (A) | Licence | What |
| --- | --- | --- | --- |
| Jolt app | `products/jolt/app/` | AGPLv3 + commercial | Explorer, clipboard panel, picker |
| Jolt client kit | `products/jolt/client/` (`@netting/jolt-client`) | Apache-2.0 | What host apps import: `pick`, `save`, `list`, `subscribe`, `pin` |
| Clip filter | `products/jolt/clip-filter/` (`@netting/clip-filter`) | Apache-2.0 | Pure TypeScript secret detector, used by the Agent and tested here |
| Fakes | `products/jolt/app/test/fakes/` | AGPLv3 | Fake Netting core and fake Agent for every cloud test |

**Decided (J9, Grant 2026-12-12):** Netting core goes in `products/netting/core/` and the Agent in `products/netting/agent/`. They are built **after** Jolt (Netting OS is last in the roadmap). Jolt Run 1 builds against the fakes and the contracts below.

Shared packages also used by other apps: `@netting/jolt-format` (Apache-2.0, .jolt reader/writer, manifest schema, export renderers; defined in `products/netting/README.md`). Where it lives is Netting OPEN 5; Run 1 assumes `products/jolt/format/` next to the client kit (A).

## Data model

```ts
Device      { id, name, os: "windows" | "macos" | "linux" | "android" | "ios",
              agentVersion, lastSeen, online }

SourceApp   "collide" | "shatter" | "frag" | "jolt" | "hoard"
            | "claude-app" | "chatgpt-app" | "claude-code" | "other-app"
            // plus processName for other-app, never window titles (A)

Item        { id, scope: "local" | "shared",
              name, kind: "file" | "folder", mime, size, sha256,
              path,                // shared: Netting path "/Projects/x.png"; local: absolute path on sourceDevice
              sourceDevice, sourceApp, createdAt, modifiedAt,
              version,             // shared only: increments on every write
              trashed: boolean, tags: string[], sessionRef?: string }   // sessionRef = Shatter/Frag session id

Clip        { id, deviceId, sourceApp, capturedAt,
              type: "text" | "markdown" | "image" | "file" | "snip",
              content?: string,    // text/markdown only, absent when filter.status != "clean"
              blobRef?: string,    // image/file/snip, Agent-local blob
              preview: string,     // first 200 chars or thumbnail ref, already filtered
              size, sha256,
              filter: { status: "clean" | "masked" | "blocked",
                        reason?: "os-private" | "app-denylist" | "secret-pattern" | "size-limit",
                        rule?: string } }   // rule id, never the matched text

PinnedClip  { id, clipId, type, content? | blobRef,   // stored on Netting core
              sourceDevice, sourceApp, capturedAt,
              pinnedBy: deviceId, pinnedAt, label?, sessionRef? }

PickRequest { requestId, hostApp: SourceApp, purpose: string,
              mode: "pick" | "save", accept: string[] /* mime globs */,
              sources: ("recent" | "clipboard" | "local" | "shared")[],
              multiple: boolean, sessionRef?: string,
              saveAs?: { name, mime, blobRef } }

PickResult  { requestId, status: "ok" | "cancelled" | "error",
              items?: ({ kind: "item"; item: Item } | { kind: "clip"; clip: Clip | PinnedClip })[],
              localPath?: string,   // temp copy on the host's PC, readable by the host app
              error?: { code, message } }
```

- **Recent** is not stored separately. It is a query over Items and PinnedClips sorted by `modifiedAt` and filtered by `sourceApp` and `sessionRef` (A).
- **Decided (J5, Grant 2026-12-12):** clip history keeps Shatter D21: 5–15 clips per PC (default 10), 250 MB per PC. No age limit. Pinned clips never expire.
- **Added (Grant 2026-12-12):** `Item` gains `format: "jolt" | "plain"` and `ownerApp?: "collide" | "frag"`; MIME for .jolt is `application/vnd.netting.jolt+zip` (see ".jolt files" below).

## Integration contract (Collide, Shatter, Frag)

Every call from a host app goes to the **Agent on the same PC** at `127.0.0.1:[agent-port]`. Host apps never call Netting core directly, and they never talk to the Jolt window directly (A). The Agent starts Jolt in picker mode if it is not running, then returns the result. Host apps use `@netting/jolt-client`, which handles the port, the app token and retries.

**Decided (J3, Grant 2026-12-12):** host apps open Jolt through the Netting Agent's local API on the same PC, as drafted. No `jolt://` protocol and no embedded picker in Run 1.

**Links, not copies (Grant 2026-12-12):** when another app inserts a Jolt file, it stores a link to the Jolt path, not a copy. `localPath` is a read cache only.

| Call | Who uses it | What it does |
| --- | --- | --- |
| `pick(PickRequest)` → `PickResult` | Frag Add photo; Collide Open from Jolt; Shatter Open file | Opens the picker and waits until Select or Cancel. The result carries the Item or Clip and a `localPath` temp copy (A: deleted after 24 h). |
| `save(PickRequest{mode:"save"})` → `PickResult` | Collide save snip to Shared; Frag share a shot | Opens the Save picker, writes to Local or Shared, returns the new Item. |
| `put({blob, name, scope, folder?, sessionRef?})` → `Item` | Collide autosave to Shared (no dialog) | Writes with no UI. Only allowed for scope and folders the user granted the app (A). |
| `list({sourceApp?, sessionRef?, scope?, type?, limit})` → `(Item \| PinnedClip)[]` | Collide Recent; Shatter clipboard sidebar (Clipboard and Copies) | Read-only query. |
| `subscribe({filters})` → Server-Sent Events | Collide Recent; Shatter sidebar | Pushes `item.*` and `clip.*` events so lists update live. |
| `pin(clipId, {label?, sessionRef?})` / `unpin(pinnedId)` | Shatter Pin; Frag pin an answer | Pins a clip to, or removes it from, Netting core. |
| `open({itemId})` | All | Brings the main Jolt window to the front with the item selected. |

**Per-app wiring (built in each app's next run: J10, Grant 2026-12-12)**

- **Collide Recent:** `list({sourceApp:"collide", limit: 20})` plus `subscribe`. Clicking a row calls `pick` only when the item is Shared and must download, otherwise it opens `localPath`.
- **Shatter clipboard:** the sidebar Clipboard section is `list({type:"pinned", sessionRef})`, and Copies is `list({type:"clip", deviceId: this})` plus Pull. Shatter stops capturing clips itself and drops its port-3600 clip store **in Shatter's next run** (J11, Grant 2026-12-12: Shatter Run 1 finished T5 with its own clipboard; it stays as built until then).
- **Frag Add photo:** `pick({accept:["image/*"], sources:["recent","clipboard","local","shared"], sessionRef})`. The photo is added to the Frag session from `localPath`.

**App identity:** each host app registers with the Agent once, from its installer or on first run, and gets an app token stored per user (A: Windows Credential Manager). The Agent rejects calls without a token. Every call is logged with app, action and item id, never content.

## Netting core and Agent APIs Jolt needs

Draft shapes. They are versioned `/v1`, JSON, checked with zod, and the Run 1 fakes implement them exactly.

### Netting Agent (each PC, `127.0.0.1:[agent-port]`, local only)

| Endpoint | Purpose |
| --- | --- |
| `POST /v1/apps/register` | Issue an app token (needs user approval in Jolt, A) |
| `GET /v1/status` | Agent version, this device, tailnet up/down, Netting core reachable |
| `GET /v1/clips?since&limit&type` | This PC's clip history, already filtered |
| `GET /v1/clips/:id` · `GET /v1/clips/:id/blob` | One clip and its blob, refused for masked or blocked clips |
| `DELETE /v1/clips/:id` · `DELETE /v1/clips` | Delete one clip or clear history |
| `GET /v1/events` (SSE) | `clip.captured`, `clip.deleted`, `item.changed`, `core.status` |
| `GET /v1/local/roots` · `GET /v1/local/list?path` · `GET /v1/local/file?path` | Browse and read Local roots |
| `POST /v1/local/write` · `POST /v1/local/rename` · `POST /v1/local/trash` | Change Local files (Recycle Bin on Windows, A) |
| `POST /v1/jolt/pick` · `POST /v1/jolt/save` · `POST /v1/jolt/put` · `GET /v1/jolt/list` · `POST /v1/jolt/open` | The host-app contract above, which the Agent relays to Jolt or answers itself |
| `GET /v1/settings/filter` · `PUT /v1/settings/filter` | App denylist and extra patterns, set from Jolt Settings |

**Capture (Agent side):** the Agent watches the clipboard (event-based where the OS allows, else polls every 500 ms, A from Shatter) and tags the foreground process as `sourceApp`. It checks the Windows private flags, runs the denylist and `@netting/clip-filter`, and only then writes to history. Capture and filter run before anything is stored, including locally.

### Netting core (`[netting-host]:[core-port]`, tailnet only)

| Endpoint | Purpose |
| --- | --- |
| `GET /v1/devices` | Devices, online state, last seen |
| `GET /v1/fs/list?path` · `GET /v1/fs/stat?path` | Browse Shared |
| `GET /v1/fs/file?path` | Download, with Range support |
| `PUT /v1/fs/file?path&ifVersion` | Upload (chunked for large files, A). `ifVersion` prevents overwriting someone else's change (409 on conflict). |
| `POST /v1/fs/mkdir` · `POST /v1/fs/move` · `POST /v1/fs/copy` · `POST /v1/fs/trash` · `POST /v1/fs/restore` · `DELETE /v1/fs/trash/:id` | Change Shared |
| `GET /v1/fs/search?q` | Name search (content search comes later) |
| `GET /v1/pins` · `POST /v1/pins` · `DELETE /v1/pins/:id` · `GET /v1/pins/:id/blob` | Pinned clips |
| `POST /v1/peer/pull` | Relay a request for another PC's unpinned clip (J4 = yes) |
| `GET /v1/events` (SSE) | `fs.changed`, `pin.added`, `pin.removed`, `device.online`, `device.offline` |
| `GET /v1/quota` | Used and limit for Shared |

**Auth (A):** each Agent enrols once with Netting core, using a one-time code shown in Jolt Settings, and gets a device key. The Agent attaches it to every core call. Jolt itself holds no core credentials and calls core only through its own Agent. The core accepts calls only on the tailnet interface. fail2ban on 443 is already decided for the host.

## Security

**Never captured, never stored, never synced**

1. Clips Windows marks private: `ExcludeClipboardContentFromMonitorProcessing`, `CanIncludeInClipboardHistory = 0`, `CanUploadToCloudClipboard = 0`. Password managers set these.
2. Clips copied while the foreground app is on the denylist. The default denylist is password managers, Windows Credential UI and the Netting/Headscale admin UI (A). Grant can add apps in Settings.
3. Netting's own secrets: device keys, app tokens, Headscale pre-auth keys. These are never in history, logs, Shared or the repository.

**Masked (`filter.status = "masked"` or `"blocked"`)**: the content is dropped before storage. Only the stub (type, time, device, app, rule id) is kept (J7). A masked clip can never be pinned, peer-pulled, returned by `pick` or `list`, or saved to Shared.

**`@netting/clip-filter` rules, Run 1 (Draft)**

- Private key blocks (`-----BEGIN … PRIVATE KEY-----`), SSH keys, PGP private blocks
- Known token shapes: AWS `AKIA…`/`ASIA…`, GitHub `ghp_` `gho_` `ghs_` `github_pat_`, Anthropic `sk-ant-`, OpenAI `sk-`, Slack `xox[abpr]-`, Stripe `sk_live_` `rk_live_`, Google `AIza…`, Tailscale/Headscale keys, JWTs (`eyJ…` three parts)
- Credential pairs: `password=`, `pwd:`, `secret=`, `token=`, `api_key=` with a value
- Connection strings with an embedded password (`scheme://user:pass@host`)
- Payment card numbers that pass a Luhn check; US SSN pattern
- Generic: a single token of 20 or more characters with no spaces, mixed character classes and high entropy (threshold tuned against a fixture set, A)
- Each rule has an id and tests with positive and negative fixtures. Fixtures are synthetic only, never real keys (the repo is public).

**Files**

- Local roots never include the protected folders `~/.ssh`, `%APPDATA%\Microsoft\Credentials` and the Netting Agent's own data folder (A).
- **Decided (J8, Grant 2026-12-12):** copying `.env`, `*.pem`, `*.key` or `id_*` files to Shared shows a warning ("This looks like a key or secrets file") with **Copy anyway** and **Cancel**. Nothing is refused. The warning is logged by file name pattern, never content.

**Transport and storage**

- PC to Netting core runs over the tailnet (WireGuard) only. App to Agent is loopback only, with an app token.
- Logs hold ids, never content.
- **Decided (J6, Grant 2026-12-12):** Run 1 relies on disk encryption of the Netting host. Per-file encryption at rest for Shared and pins goes on the Later list.

## Conflicts, .jolt files and AI (Grant 2026-12-12)

**Conflict window.** Jolt owns the conflict window every app uses. It shows both versions with **Save as a copy**, **Merge** and **Overwrite** (the overwritten version goes to Trash). Contract, Draft: `jolt.resolveConflict({ path, mine, theirs, baseRev })` → `copy | merge | overwrite`, through the Agent. It replaces the plain `ifVersion` 409 prompt in T3.

**.jolt files.** `.jolt` is Netting's zip format: one common folder packed as a zip that can hold anything (`products/netting/README.md`, ".jolt file format").
- Only multi-part work saves as .jolt (markups, sessions, notes with assets). Single `.md` and `.png` files stay plain.
- Layout: `manifest.json`, `content/`, `assets/`, `preview/thumb.png`. Kinds: **generic** (no `ownerApp`; plain `.zip` counts) and **app session** (`ownerApp` `collide` or `frag`, with their own display instructions).
- **Jolt opens .jolt and .zip files like folders.** Collide does not open zips; .jolt replaces Collide's source files. There are no existing Collide source files to convert.
- In Jolt you can open a session folder and add photos and snips directly, without opening Frag.
- On a .jolt conflict Jolt asks whether to **Update** (newest wins, replaced version kept in history) or **Merge** (file lists combined; a file changed on both PCs is kept twice as `name (pc-2).ext`). How this fits with the conflict window's three buttons is Netting OPEN 3 (A for Run 1: .jolt items show Update / Merge, plain files show Save as a copy / Merge / Overwrite).
- **Exports:** every app's Copy and Save to Downloads call one Jolt function, `export(itemId, target, purpose)`. Default format per content type is deferred (J-F3); renderers are stubs in Run 1.

**AI.** Jolt's AI actions go through Netting core. With no Netting host reachable they show only if this PC is connected to Claude directly; otherwise they are hidden.

## Run 1 vs later

**Run 1 (this spec)**

- Jolt app, **Windows only** (J12): the prototype explorer, the clipboard panel, the picker and the conflict window, against the fake Netting core and fake Agent.
- Opening .jolt and .zip files as folders, with `@netting/jolt-format` (export renderers stubbed).
- Shared file operations (prototype toolbar), This PC browsing (whole PC minus protected folders), Other devices browsing, and copy across.
- Clipboard history from the Agent, filter display, pin and unpin, and Save a clip as a file.
- `@netting/jolt-client` (Apache-2.0) with `pick`, `save`, `put`, `list`, `subscribe`, `pin`, `open`, plus a **reference test host** (a small page that acts as Collide, Shatter and Frag in tests).
- `@netting/clip-filter` with its fixture tests.
- An offline test installer (like Shatter T11).

**Later**

- The Collide, Shatter and Frag hookups, in each app's next run (J10), including Shatter dropping its own clipboard (J11)
- Real Netting core (`products/netting/core/`) and Agent (`products/netting/agent/`) wiring, after their run (J9)
- Per-file encryption at rest on the Netting host (J6)
- Hoard (mobile) using the same contract
- Version history for plain files (Netting OPEN 4), a Trash retention policy
- Content search, thumbnails cache, previews for more file types
- Share links outside the tailnet (if ever), multiple users, quotas per user
- macOS and Linux builds of Jolt and the Agent
- Session-scoped views (all items for one Shatter or Frag session)

## Run brief

### Task board (Draft; J1–J12 answered 2026-12-12, tickets in `tickets/`)

| ID | Task | Acceptance check | Depends on |
| --- | --- | --- | --- |
| T1 | Scaffold from the Collide shell, icons (flame set), reference harness, `__jolt` test hook | App opens; Vitest, Playwright and Electron smoke pass; icons in window, taskbar and installer | — |
| T2 | Fakes and clients: fake Netting core and fake Agent implementing the `/v1` tables; zod schemas; Netting status pill and the unreachable state | Contract tests pass against the fakes; stopping the fake core shows the unreachable state within 5 s | T1 |
| T3 | Shared explorer in the prototype layout: path tabs, address bar, folder sidebar, list/grid, upload, download, rename, move, mkdir, trash, restore; conflict window (Save as a copy / Merge / Overwrite) on 409; live updates from SSE | Two Jolt instances on one machine: a change on one shows on the other within 5 s; all three conflict buttons are tested | T2 |
| T4 | This PC and Other devices: whole-PC tree minus protected folders, other devices' last-known lists, copy across both ways, Shift+drag move with confirm, name clash prompt, key-file warning (J8); offline state (J2) | e2e drags both ways; protected folders never listed; key-file copy warns; offline greys Shared but This PC still works | T2 |
| T5 | `@netting/clip-filter`: every rule, with synthetic fixtures | 100% of positive fixtures flagged, 0 of the negative set flagged; no real secrets in the repo | — |
| T6 | Clipboard panel: history from the Agent, filters, blocked stubs, Copy, Save as file, Delete, Clear | A fake Agent capture shows within 1 s; masked clips never show content | T2, T5 |
| T7 | Pin and unpin, Pinned section, peer pull with **Pull** (J4) | Pin on instance A shows on B within 2 s; pinning a masked clip is refused | T6 |
| T8 | Picker and Save picker windows; `@netting/jolt-client`; reference test host; app registration | Reference host gets a file and a clip back in 2 clicks; Cancel returns `cancelled`; an unregistered app is rejected | T3, T6 |
| T9 | Settings: Netting address, device enrolment code, filter denylist, clip limits (D21: 5–15, default 10, 250 MB) | Values persist; limits clamp to 5–15; secrets never written to `settings.json` | T2 |
| T9b | .jolt and .zip open as folders (`@netting/jolt-format` reader, manifest zod schema), add photos/snips to a session folder, Update / Merge on .jolt conflict | A fixture .jolt opens, lists `content/` and `assets/`, and a photo added in Jolt is in the zip after save | T3 |
| T10 | Test build (offline installer) | Installs and runs on Windows against the fakes (Grant checks) | All |
| T11 | Handoff | `HANDOFF.md` matches the board | All attempted |

### Rules (same as Shatter)

- Tests first (Lydia) on `jolt/T<n>-<slug>`, cut from `jolt/run`. Commit messages start with the task id.
- Coder (Hrongar) never edits Lydia's tests. Reviewer (Farengar) gets at most 2 rounds. 2 failed Coder cycles means Blocked plus an `ISSUES.md` row.
- The Planner squash-merges into `jolt/run`. One draft pull request into `development` goes up at the end. Grant merges. Nothing goes to `main`.
- The run never edits `products/collide/`, `products/shatter/`, `products/frag/` or `products/netting/`.
- SPDX header on every source file: `AGPL-3.0-only` for the app, `Apache-2.0` for `client/`, `clip-filter/` and `format/` (J12).
- Design tokens only. Never redraw the mark.
- The repository is public. No secrets, real tailnet names, device names or personal data. Fixtures are synthetic.
- Never: GitHub hosting of user data, Claude or OpenAI API calls, any cloud storage outside Netting.
- From 4 h 15 min after the start, or at the first usage warning, start no new task. Park the current one, update `HANDOFF.md` and push.

## Decisions J1–J12 (Grant 2026-12-12)

| ID | Question | Answer |
| --- | --- | --- |
| J1 | What is Local? | The whole PC (This PC tree), minus protected folders |
| J2 | Netting unreachable mid-use | Keep This PC and this PC's clips usable; grey Shared, pins and other devices, marked offline |
| J3 | How host apps open Jolt | Through the Netting Agent's local API on the same PC |
| J4 | Unpinned clips on other PCs | Yes: listed with source PC, fetched with Pull |
| J5 | Clip history limits | Keep Shatter D21 (5–15, default 10, 250 MB per PC); no age limit; pins never expire |
| J6 | Encryption at rest | Disk encryption only in Run 1; per-file encryption later |
| J7 | Blocked clips | Keep a stub row, never the content |
| J8 | Key-like files to Shared | Warn and confirm; never refuse |
| J9 | Netting core and Agent | `products/netting/core/` and `products/netting/agent/`, built after Jolt; Jolt Run 1 on fakes |
| J10 | App hookups | In each app's next run; Jolt Run 1 uses a reference test host |
| J11 | Shatter T5 | Keep as built; Shatter migrates to Jolt in its next run |
| J12 | Small items | Theme Aura Lichen; SPDX `AGPL-3.0-only`; Windows only in Run 1 |

## Still OPEN (do not block Run 1)

- **J-F3:** default export format per content type (renderers stubbed).
- **Picker (decided 2026-12-14):** host apps open the full Jolt app, which offers Open in <host>; the clipboard is the only part of Jolt embedded in other apps.
- **OPEN (picker follow-up):** (1) T8 already built the separate Picker and Save picker windows: rework them into the full-app flow in Run 1 or the next run? (2) The Save variant ("Save to Jolt", used by Collide save snip and Shatter pin) is not covered by the decision: full app with a Save here bar, or keep a Save window?
- **Netting OPEN 3 and 5:** how the .jolt Update / Merge choice fits the three-button conflict window, and where `@netting/jolt-format` lives. Run 1 uses the (A) lines above.
