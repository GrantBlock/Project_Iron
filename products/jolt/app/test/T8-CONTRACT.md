<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T8 contract the tests demand (Lydia)
> **R2-2 (Jolt Run 2):** section 4 (the Picker window) no longer applies to pick requests; see `R2-2-CONTRACT.md`. **R2-3:** the Save picker window is retired too (`R2-3-CONTRACT.md`); no picker window or `?picker=` page exists for any mode.


The Coder implements exactly this; the tests are the definition of done and are never edited by the Coder. (A) marks a choice the tests made where the SPEC and the prototype are silent. The Picker is not redlined (SPEC: first-pass layout), so the reference spec checks only what the prototype shows.

| File | Runs | What it checks |
| --- | --- | --- |
| `../../client/test/client.test.ts` | `cd ../client && pnpm test` | the kit: every call, zod, typed errors, retries, subscribe, purity (SPDX, no import from the app, package.json, README) |
| `test/contract/t8-jolt.contract.test.ts` | `pnpm test` | the fake Agent's host-app side: queue and relay, registration approval, localPath, masked refusals, save, put grants, list, pin, open, log |
| `e2e/t8-picker.spec.ts` (+ `e2e/t8-helpers.ts`) | `pnpm e2e` | the Picker, Save picker and approval prompt as pages of the browser build (fake Agent :17811) |
| `e2e-electron/t8-picker.spec.ts` | `xvfb-run -a pnpm e2e:electron` | the same in Electron: separate always-on-top windows, close = cancel, Jolt started later, `open` |
| `reference/specs/t8-picker.spec.ts` (+ `reference/t8-helpers.ts`, `reference/proto-shim-t8.js`) | `pnpm ref` | prototype first (passes now), then the app |
| `test/reference-host/host.ts` | imported by the e2e specs | the reference host: Collide, Shatter, Frag through the kit |

Scaffolding Lydia already wrote: `products/jolt/client/{package.json,tsconfig.json,vitest.config.ts,pnpm-lock.yaml}` (name `@netting/jolt-client`, private, Apache-2.0, `zod ^4.6.7` the only dependency, dev versions as the app). **The Coder writes `client/src/` and `client/README.md`**, and the app side below. App `tsconfig`/Playwright import the kit's source by relative path (`../../client/src/index`), so `client/node_modules` (`pnpm install` in `client/`) must exist.

## 1. `@netting/jolt-client` (`products/jolt/client/src/`, every `.ts` starts `// SPDX-License-Identifier: Apache-2.0`, imports only `zod` and files inside `src/`; no `node:` modules (A: it must run in Node 18+, Electron and browsers: global `fetch` and `crypto.randomUUID` only))

`src/index.ts` exports `createJoltClient`, the error classes, and the types `PickRequest`, `PickResult`, `Item`, `Clip`, `PinnedClip`, `SourceApp`, `JoltEvent`. The kit has its own zod schemas (copies of the SPEC "Data model"; same rules as the app's, including: a masked or blocked clip with `content` or `blobRef` is invalid).

`createJoltClient({ baseUrl?, port?, token?, app?, fetch?, retries?, backoffMs? })`:
- address: `baseUrl`, else `http://127.0.0.1:<port>`, else `http://127.0.0.1:3800` (A, ISSUES 2). Only loopback hosts (`127.0.0.1`, `localhost`, `[::1]`), else it throws at creation.
- `fetch` defaults to the global; `retries` default 3 (= up to 4 attempts, A); `backoffMs` default 200, doubled each retry (A). Only a rejected `fetch` (connection refused or any network failure) is retried; an HTTP answer never is. After the last attempt: `JoltUnavailable`.
- `token` read-only property (`client.token`): `undefined` until set by the option or `register`. Every call sends `Authorization: Bearer <token>` when there is one (it still sends the call without: the Agent answers 401).
- `app`: the host app used as `hostApp`; `register(appName)` sets it too.

| Call | Request | Resolves |
| --- | --- | --- |
| `register(appName, { grants? })` | `POST /v1/apps/register {app, grants?}`; `grants: {scope:"shared"\|"local", folder}[]` | `{app, token}` (token >= 16 chars); stores the token. No client timeout (the user may take minutes to approve). |
| `pick(req)` | `POST /v1/jolt/pick`, body = the whole PickRequest: `{requestId, hostApp, purpose, mode:"pick", accept, sources, multiple, sessionRef?}`. The client adds `requestId` (fresh `crypto.randomUUID()` when absent), `hostApp` (= `req.hostApp ?? app`; neither: `JoltError`, nothing sent), `multiple:false`. | `PickResult`. No client timeout. |
| `save(req, content)` | `POST /v1/jolt/save`: PickRequest with `mode:"save"`, `saveAs:{name, mime, blobRef:"inline"}`, `accept:[]`/`sources:[]` when absent, plus `contentBase64` = the bytes (a string is UTF-8). Missing `saveAs` or content: `JoltError`, nothing sent. (A: Run 1 saves only inline content.) | `PickResult` |
| `put({blob, name, scope, folder?, sessionRef?})` | `POST /v1/jolt/put {name, scope, folder?, sessionRef?, contentBase64}` (absent keys not sent) | `Item` |
| `list(query)` | `GET /v1/jolt/list?sourceApp&sessionRef&scope&type&limit` (only the keys given) | the `items` array: `(Item \| PinnedClip \| Clip)[]` |
| `subscribe(filters, onEvent, opts?)` | `GET /v1/events` (SSE, `Accept: text/event-stream`); `filters: {types?: string[] (event-type prefixes, e.g. ["clip.","item."]), sourceApp?}` (`sourceApp` narrows `clip.captured` by `clip.sourceApp`); `opts: {onOpen?, onError?}` | returns `unsubscribe()` synchronously (idempotent; closes the connection). Events are zod-checked `AgentEvent`s (`clip.captured`, `clip.deleted`, `item.changed`, `core.status`); Jolt-internal `jolt.*` events and unknown types are dropped. |
| `pin(clipId, {label?, sessionRef?})` | `POST /v1/jolt/pin {clipId, label?, sessionRef?}` | `PinnedClip` |
| `unpin(pinnedId)` | `POST /v1/jolt/unpin {pinnedId}` | `undefined` |
| `open({itemId})` | `POST /v1/jolt/open {itemId}` | `undefined` (the answer must be `{ok:true}`) |

Errors (all extend `JoltError extends Error`, with `status?: number` and `code: string` from the body's `error.code`, `message` from `error.message`; body not JSON: code `"error"`, message the text): 400 `JoltBadRequest`, 401 `JoltUnauthorized` (`code "unauthorized"`), 403 `JoltForbidden`, 404 `JoltNotFound`, any status >= 500 and a network failure after the retries `JoltUnavailable`, an answer that fails zod or is not JSON `JoltProtocolError`. Defence in depth: a `pick` result or `list` answer holding a clip whose `filter.status` is not `clean` is a `JoltProtocolError`.

`client/README.md`: first line `<!-- SPDX-License-Identifier: Apache-2.0 -->`; documents the contract above (each call, the errors, `localPath`, registration and grants).

## 2. Registration and grants (Agent, fake)

`POST /v1/apps/register {app, grants?}`; `grants` is the list of `{scope, folder}` the app asks for. In `registration: "auto"` (default) the token is issued at once; in `"prompt"` the call waits until Jolt approves (`200 {app, token}`) or denies (`403 registration_denied`). `grants` omitted: no restriction (keeps T2); `grants: []`: nothing allowed; the approved grants are the requested ones (A).

## 3. Fake Agent additions (`test/fakes/fakeAgent.ts`; the Coder's file, Lydia does not edit it)

Everything new is also implemented in `fakeAgent.ts` only; `AgentEventSchema` in `src/contract/agent.ts` gains the `jolt.*` events below, and `JoltListResponseSchema` also accepts `Clip`.

**Modes (A).** `GET`/`PUT /v1/jolt/test/mode` (no token), body/answer `{jolt: "stub"\|"live", registration: "auto"\|"prompt"}`; PUT takes either key, bad value 400. A fresh fake is `{jolt:"stub", registration:"auto"}`: **stub mode behaves exactly as T2** (pick/save answer `cancelled` at once, put returns an Item and writes nothing), so `agent.contract.test.ts` keeps passing. `POST /v1/jolt/test/reset` (no token): answers every open request `cancelled`, denies pending registrations, forgets tokens, the registry and the log. Everything below is **live mode** (except as noted).

**Registration.** `GET /v1/apps/registrations` → `{registrations: [{id, app, grants?}]}` (pending); `POST /v1/apps/registrations/:id/approve|deny` → `{ok:true}`, unknown or answered id 404. Event `jolt.registration.requested {id, app, grants?}` and `jolt.registration.closed {id}`. Each register in live mode is logged (action `register`).

**Pick and save.** `POST /v1/jolt/pick|save` (token first, then body, then): the token's app must equal `hostApp` (else 403 `app_mismatch`); a save needs `contentBase64` (else 400 `content_required`) and `saveAs`. The request joins the queue and the HTTP call stays open until Jolt answers; if the host disconnects the request leaves the queue. Jolt-facing (no token, loopback, A):
- `GET /v1/jolt/requests` → `{requests: (PickRequest & {app})[]}` oldest first (a save's `saveAs` has `name`, `mime`, `blobRef:"inline"`, never the bytes); `GET /v1/jolt/requests/:id` → one or 404.
- `POST /v1/jolt/requests/:id/result` body `PickResult` → `{ok:true}` and the host's call answers with it. 404 unknown or answered; 400 `requestId` differs or missing; 400 for `ok` on a save request; **403 `clip_refused`** if any entry is a clip with `filter.status` masked/blocked (request stays open). For an `ok` pick the Agent fills `localPath` when absent: a Shared item: a temp copy named like the item (`os.tmpdir()/jolt-pick-*/<name>`; deleted after 24 h, A); a Local item: the item's own path; an image/file/snip clip with a blob: a temp file of the blob; a text clip: none.
- `POST /v1/jolt/requests/:id/save {name, scope: "local"\|"shared"}` → the `PickResult` (also the host's answer): writes the held bytes to Shared `/Inbox/<name>` (created if missing) through core, or Local `<first local root>/Jolt/<name>`; the Item has `sourceApp` = the host; name taken: ` (2)`, ` (3)`… before the extension, nothing overwritten; bad name (empty, `/`, `\`, `..`) or scope 400 (request stays); core down for Shared 502 `core_unreachable` (stays). 400 on a pick request.
- Events: `jolt.pick.requested {requestId, hostApp, purpose, mode}`, `jolt.pick.closed {requestId}` (answered or abandoned). Stub mode emits none.

**put.** Live: checks grants (shared: `folder` equal to or below a granted folder, compared by path segments, so `/T8x` is not under `/T8`; no folder = `/`; `..` segments refused; local: under a granted absolute folder inside the Local root) → else 403 `not_granted`; bad name 400. Writes (Shared: core `PUT /v1/fs/file` with missing parent folders created; Local: file on disk, folders created), returns the Item with `sourceApp` = the token's app, and records it in the registry (for `list`, `open`, Recent).

**list.** Live: `type` omitted or `item`: registry Items (not trashed); `pinned`: core pins; `clip`: this PC's **clean** clips only (a masked or blocked clip never, not even as a stub). Filters `sourceApp`, `sessionRef`, `scope` (items), `limit`; newest first. Bad `type`/`scope`/`limit` 400.

**pin / unpin** (new, A; both modes): `POST /v1/jolt/pin {clipId, label?, sessionRef?}` → `PinnedClip` (core `POST /v1/pins`, `pinnedBy` = this device id, blob sent for image/file/snip); masked/blocked 403 `clip_refused` before anything else; unknown clip 404; `POST /v1/jolt/unpin {pinnedId}` → `{ok:true}` or 404.

**open.** Live: known item id → `{ok:true}` and event `jolt.open.requested {item}`; unknown 404 `unknown_item`.

**Log.** `GET /v1/jolt/log` (no token; test hook) → `{entries: {at, app, action, itemId?, outcome?}[]}`. One entry per authenticated host call and registration: `action` in register, pick, save, put, list, open, pin, unpin; `itemId` = the Item, clip, pin or (pick/save) first returned entry's id; `outcome` ok/cancelled/error for pick and save. No other keys: never content, names, bytes or tokens. A 401 call is not logged.

## 4. The Jolt app

**Opening.** The main process (Electron) and the page (browser build) learn of requests from the Agent: `GET /v1/jolt/requests` at start and `jolt.pick.requested` / `jolt.pick.closed` on `/v1/events`. Electron opens one **separate always-on-top `BrowserWindow`** per request (title exactly the picker title below; loads `jolt://app/?picker=<requestId>`, in dev `<JOLT_DEV_URL>/?picker=<requestId>`); closing it (X, `win.close()`) before an answer sends `{requestId, status:"cancelled"}`; after an answer, or on `jolt.pick.closed`, the window closes. The page may reach the Agent by any route (its own fetch, or the bridge). Browser build: `/?agent=<url>&picker=<requestId>` shows the Picker alone; after the answer the dialog is removed and `data-testid="picker-done"` with `data-status="ok|cancelled"` is shown; an unknown request: `data-testid="picker-gone"`. Registration prompts and `jolt.open.requested` are handled by the main page (both builds): `open` navigates the active tab to the item's folder and selects it (`state().activePath`, `state().selection = [name]`) and focuses the main window.

**Title.** Pick: `Jolt — choose for <Host>: <purpose>`; save: `Jolt — save for <Host>: <purpose>` (A). `<Host>` is the app name capitalised (Collide, Shatter, Frag). The window title, the page `<title>` and `picker-title` are the same text.

**Test ids, roles, names.**

| Test id | Element |
| --- | --- |
| `picker` | the dialog root: `role="dialog"`, `aria-modal="true"`, `aria-labelledby` = `picker-title`; `data-mode="pick\|save"`, `data-request-id` |
| `picker-title` | the title text |
| `picker-sources` | group, `aria-label="Source"`; buttons named Recent, Clipboard, Local, Shared, only those in `sources`, in the host's order; `aria-pressed`; the first listed is pressed at start. Absent in save mode. |
| `picker-accepts` | the chip: text starts `Accepts:` and names the globs (`Accepts: image/*`) |
| `picker-grid`, `picker-card` | one card per item/clip: a `button`, `aria-selected`, `data-item-id` (Item or Clip id), `data-scope` (`local\|shared\|clip`), `data-kind` (`item\|clip`) |
| `picker-card-name`, `picker-card-meta` | name; meta `<PC name> · <app> · <relative time>` (the prototype's) |
| `picker-empty` | when there is nothing: `Nothing <Host> accepts here.` |
| `picker-selection` | `Nothing selected`, or `<name> · <Shared\|Local\|Clipboard> · from <PC>` (the prototype's) |
| `picker-select` | primary button: named `Select` (pick) / `Save` (save); disabled until a card is chosen (save: until the name is valid) |
| `picker-cancel` | the footer button named `Cancel` |
| `picker-name` | save mode: text input labelled Name, value `saveAs.name`; empty or containing `/` `\` disables Save |
| `picker-dest` | save mode: group `aria-label="Destination"`, buttons Local and Shared (`aria-pressed`), Shared default (A) |
| `picker-done`, `picker-gone` | browser build end states |
| `approval-prompt` | main window dialog, `role="dialog"`, `data-app`, accessible name `Allow <Host> to use Jolt?`; `approval-grants` lists the requested folders (text contains the folder); `approval-allow` (Allow), `approval-deny` (Deny). One shown at a time, oldest first. |

**Behaviour.** Enter selects the chosen card (nothing chosen: nothing); in save mode Enter in the name field saves; Esc cancels; double-click on a card selects it; a click on a card then `picker-select` is the 2-click path (the first source tab must hold the item, so no tab click). Choosing a tab clears the selection. `accept` globs: `*/*`, `type/*`, exact; empty list = everything (A). An Item matches by `mime`; a clip by its type (A): image/snip `image/png`, text `text/plain`, markdown `text/markdown`, file `application/octet-stream`. Sources (A): **Recent** = `GET /v1/jolt/list` (items and pins, newest first, `sessionRef` of the request when given), **Clipboard** = this PC's clean clips (`GET /v1/clips`, stubs never shown, never returned), **Local** and **Shared** = files only, found recursively under the Local roots / Shared `/`, newest first, trashed and protected paths never. Result: `{requestId, status:"ok", items:[{kind:"item",item}|{kind:"clip",clip}]}`; `multiple:true` behaves as false in Run 1 (A). The page posts it to `/result` (pick) or `/save` (save); `localPath` is filled by the Agent. Save picker writes through `/save`; a failure shows `data-testid="picker-error"` and stays open.

## 5. Reference host (`test/reference-host/host.ts`, Lydia's)

`createReferenceHost("collide"|"shatter"|"frag", {agentUrl, grants?, backoffMs?})` → `{app, label, client, title(), register(), startPick(over), startSave(file, over), addPhoto(), openFromJolt(), openFile(), saveSnip(file)}`; `startPick`/`startSave` return `{requestId, result}` without waiting. Frag: purpose Add photo, `accept ["image/*"]`, sources recent, clipboard, local, shared. Collide: Open from Jolt, `text/markdown` + `image/png`, recent, shared, local; save purpose Save snip. Shatter: Open file, `*/*`, clipboard, recent. It imports `../../../client/src/index`.

## 6. Reference spec and the prototype

Passes on the prototype now (11 tests, `REF_TARGET=prototype pnpm exec playwright test -c reference/playwright.config.ts --project=prototype t8`). `reference/proto-shim-t8.js` (Lydia's) adds the `picker-*` ids to the prototype; the app project needs the ids of section 4 and the fake's live mode; `reference/global-setup.ts` already starts core :17820 and Agent :17821 (`REF_AGENT_PORT`). Not checked on both because they differ: exact title, Select label, starting source.

## 7. Not run yet; open points for Grant (A)

None of these can pass before the kit and the app exist (`tsc` reports only the missing `client/src` and what cascades). Verified: the client tests pass 31 of 32 against a throw-away implementation (the 32nd is the README), the reference spec passes on the prototype, eslint is clean. Open: (1) `put` grants are what the app asks for at registration and the user approves (SPEC A); (2) 4 attempts = 3 retries; (3) Save destination folders `/Inbox` and `<Local root>/Jolt`; (4) Recent/Local/Shared tab contents above; (5) `pin`/`unpin` endpoints are not in the SPEC Agent table (`POST /v1/jolt/pin|unpin`); (6) `multiple` not built in Run 1; (7) the picker window page may use the Agent directly (CORS `*`, token-free) in the fake: the real Agent needs an Origin or token check there (ISSUES 10).

## 8. Security rules added after Farengar's review r1 (item 6; `test/contract/t8-security.contract.test.ts`)

- **Omitted grants = none (Planner decision, A, recorded for Grant).** `register` with `grants` omitted or `[]` gives a token with no `put` grants (`put` 403 `not_granted`, `list`/`pick` work). This replaces the section 2 sentence "omitted: no restriction" for live mode (stub mode stays as T2). The tests that relied on it now give explicit grants (`// UPDATED T8 r1`).
- **App `jolt`** (prompt or auto mode, with or without `grants` in the body): the token never has grants; `put` to Shared or Local is 403 `not_granted`, `list` works.
- **Local `put` and symlinks:** the target is resolved with `realpath` (for a new file the deepest existing ancestor); a folder that is or passes through a link leading elsewhere in the Local root or outside it is 403, and an existing link file is never written through (403, target unchanged). A plain write below a granted folder works.
- **Names (put, `/save` and `saveAs.name`):** an unsafe name is **refused, never changed**: 400 `bad_name` (the request stays open for `/save`). Unsafe = empty, `.`/`..`, containing NUL or any control character, `/ \ : * ? " < > |`, ending in a dot or a space, or a Windows device name (`CON PRN AUX NUL COM1-9 LPT1-9`) alone or before an extension, any case. `console.txt`, `com10.txt`, `a.b.txt`, `snip 1.png` are fine.
- **`localPath`:** always a path inside `os.tmpdir()` (checked after `realpath`) with a safe base name (the rules above); a Shared item whose own name is unsafe (made on another OS) gets a safe replacement name (A: any, e.g. `item` plus the extension); the bytes are the item's.
- **Tests no longer need the page to stay open after an answer:** the click counter now lives in the test process (`countClicks(page).count()`), so the Electron spec does not read the window after its answer and `CLOSE_DELAY_MS` can be 0.
