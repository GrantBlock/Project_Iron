<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# R2-2 contract the tests demand: Open from another app (Lydia)

Jolt Run 2, task R2-2 (`../../RUN2.md`, `../../tickets/T13.md`, README "Open from another app", prototype screen 3). The Coder (Hrongar) implements exactly this; the tests are never edited by the Coder. (A) = a choice the tests made where RUN2 and the prototype are silent. It **replaces section 4 of `T8-CONTRACT.md` for pick requests**; the registration approval prompt, grants, the fake Agent's queue and the Save picker (until R2-3) stay as T8 says.

| File | Runs | What it checks |
| --- | --- | --- |
| `e2e/t8-picker.spec.ts` (+ `e2e/t8-helpers.ts`) | `pnpm e2e` | the flow in the browser build: tab, bar, dimmed files, Open in <Host>, Cancel, close, clips, several requests, security checks; Save picker tests unchanged |
| `e2e-electron/t8-picker.spec.ts` | `xvfb-run -a pnpm e2e:electron` | the same in Electron: one window only, the main window is shown/focused, Jolt started later |
| `reference/specs/t8-picker.spec.ts` (+ `reference/t8-helpers.ts`, `reference/proto-shim-t8.js`) | `pnpm ref` | screen 3 on prototype v2 and the app |
| `../client/test/client.test.ts` | `cd ../client && pnpm test` | `pick` sends `start` and `multiple` when given |
| `test/contract/t8-jolt.contract.test.ts` | `pnpm test` | the fake Agent keeps `start`; a `multiple` request takes several items |
| `test/reference-host/host.ts` | imported | `PickOverrides.start`, `.multiple`; the pick resolves when Open in <Host> is pressed |

## 1. Request: new optional fields (A)

- `PickRequest.start?: string`: a Shared path (`/Snips`) or a This PC location (`pc-1:/Documents`, T4 form). Absent: the Shared root. A start that does not exist or cannot be listed: the tab opens on the Shared root (A). `@netting/jolt-client` `pick` passes `start` through; the schemas of the kit and the app accept it (optional string). The fake Agent lists it in `GET /v1/jolt/requests` unchanged.
- `PickRequest.multiple` (already in the schema): the kit's `pick` sends `req.multiple ?? false`. With `multiple: true` the fake Agent's `/result` accepts several `items` (`localPath` = the first item's copy, A).
- One tab per request (A): a second request opens a second tab; requests never share a tab or a bar.

## 2. The request tab

- A pick request (Electron: from the Agent's queue at start, `jolt.pick.requested`, and every stream reopen; browser build: the page, the same way) opens a **new folder tab**, puts it in front, and shows the main window (Electron: restored if minimized, shown if hidden, focused). No `BrowserWindow` is created for it, no `?picker=` URL is used: `/?agent=…&picker=<a pick request id>` shows the normal main app (no `picker` / `picker-done` / `picker-gone` test ids). A request already in the queue when Jolt starts opens its tab as soon as the main window is ready.
- The tab is an ordinary folder tab (`folder-tab`, history, ✕ named **Close tab**) with `data-request-id="<id>"` on the tab element. Its folder is `start`, else the Shared root; `activePath` follows T3/T4.
- The whole app works as usual in the tab (open folders, sidebar, view toggle, search, other tabs).

## 3. Hook: `window.__jolt.state()` (version stays 1)

| Field | Type | Meaning |
| --- | --- | --- |
| `request` | `{ id, host, mode, accepts } \| null` | the request of the tab in front: `id` the `requestId` (non-empty string), `host` the host app id (`frag`), `mode` `"pick"` (R2-3 adds `"save"`), `accepts` the request's `accept` globs (`["image/*"]`; the prototype shim gives `[<its Accepts text>]`, so specs never compare `accepts` across targets). `null` in a tab without a request, and when no request is open |
| `tabs[i].request` | `string \| null` | (app only) the request id of that tab |

## 4. The bar and the buttons (test ids; roles and names as written)

| Test id | Element |
| --- | --- |
| `req-bar` | the orange bar, **above the columns** (its bottom is at or above the top of `col-files` and `col-open`), only in the request tab; absent (app) / hidden (prototype) otherwise. App: `data-request-id`, `data-host` |
| text of `req-bar` | contains `Opened from <Host>` (`<Host>` = the app name capitalised: Collide, Shatter, Frag) |
| `req-accepts` | text starts `Accepts: ` and ends ` · select one, then Open in <Host>`. The app writes the globs joined by `, ` (`Accepts: image/*`, `Accepts: text/markdown, image/png`); `*/*` or an empty list is `Accepts: any file` (A) |
| `req-selection` | `Nothing selected`; the file's name; the name then ` · <Host> can't open this type` when the selected file is not accepted; with several selected (`multiple`) `<n> selected` plus the same suffix if any is not accepted (A) |
| `req-cancel` | button **Cancel** |
| `req-open` | button **Open in <Host>**; **enabled only if the selection can be sent**: one accepted file, or with `multiple: true` one or more files and every one accepted. A selected folder, nothing selected, or any non-accepted file: `disabled` |
| `open-in-host` | the foot button of the Open pane, name **Open in <Host>** (same enabled rule, for the one selected file). While the request tab is in front it **replaces** the button **Open in Collide to edit** (that button is absent; it is back in a tab without a request). Never present without a request tab in front |
| `data-accepted` | on file rows (`<tr>` of the list) and file tiles (`grid-item`) in the request tab: `"true"` or `"false"`. `"false"` = dimmed (opacity of the prototype's `.na`, .38) but still selectable. **Folders never carry `data-accepted="false"`** (no attribute at all) and still open. No `data-accepted` anywhere in a tab without a request |
| `clip-action-open-in-host` | button **Open in <Host>** among the actions of the selected clip row (before Copy), only when: a request tab is in front, its request lists the `clipboard` source, and the clip is clean and its type is accepted (accept rule of T8 section 4: image/snip `image/png`, text `text/plain`, markdown `text/markdown`, file `application/octet-stream`). A masked or blocked stub never has it (stubs keep Delete only). Never without a request |

Accept rule for files: an Item matches by its `mime` against the request's globs (`*/*`, `type/*`, exact; empty list = everything), as T8.

## 5. Answers

- **Open in <Host>** (bar, foot button or clip action) answers the host with the same `PickResult` as T8: `{requestId, status:"ok", items:[{kind:"item",item}|{kind:"clip",clip}], localPath}` through the Agent's `/result` (`localPath` filled by the Agent: a temp copy of a Shared item, the Local file's own path, a temp file of an image clip, none for a text clip). The tab closes at once (it is gone from `state().tabs`, `state().request` is `null`). A second press while the answer is in flight sends nothing more (the host sees one answer, the page no error).
- **Cancel** (`req-cancel`) and closing the tab with ✕ answer `{requestId, status:"cancelled"}` and close the tab (the same for Escape is not required). Closing the window or quitting is not a cancel (the Agent keeps the request, T8 "Jolt not running").
- Host-side close (`jolt.pick.closed`: the host disconnected, the Agent was reset) closes the tab without sending anything.
- A masked or blocked clip can never be returned: the Agent's `/result` keeps answering 403 `clip_refused` and the tab stays open.
- Several requests: each has its tab and bar; switching tabs switches the bar, `state().request` and the buttons. Answering one leaves the others. No **Open in <Host>** (bar, foot button, clip action) exists anywhere while no request tab is in front (A).
- Not changed: the registration approval prompt (`approval-prompt`, Allow/Deny, grants list), grants, the list-only `jolt` token, unregistered apps 401 with nothing queued, `open`, `put`.
- **Save requests** still open the Save picker window until R2-3 (A): the T8 Save picker tests stay as they are and R2-3 replaces them.

## 6. Prototype v2 differences the reference spec knows (not the app's fault)

The prototype keeps one global request (not per tab), its Cancel keeps the tab open (only the bar goes), closing the tab with ✕ leaves the bar, and it has no `localPath` or host. The reference spec therefore checks tab removal after Cancel and ✕, and the host's result, on the app only; everything else (tab, bar, texts, dimming, buttons, enabled rules, after Open in the bar gone and no request) on both.
