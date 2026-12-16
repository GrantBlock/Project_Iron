<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# R2-3 contract the tests demand: Save to Jolt with a Save here bar (Lydia)

Jolt Run 2, task R2-3 (`../../RUN2.md`, `../../tickets/T13.md`, ISSUES 19, 21 and 29). The Coder (Hrongar) implements exactly this; the tests are never edited by the Coder. (A) = a choice the tests made where RUN2 and the prototype are silent. It builds on `R2-2-CONTRACT.md` (the request tab, the bar, the hook, Cancel / ✕ / host close) and **replaces section 4 of `T8-CONTRACT.md` for save requests**: after this task **no picker `BrowserWindow` and no `?picker=` page exists for any mode**. The registration approval prompt, grants, the fake Agent's queue, `put`, `open`, the log and the J8 rule are unchanged.

**Prototype v2 has no Save bar** (checked: its only request bar is "Opened from <Host>"), so the save spec is **app-only**: the reference spec's save tests `test.skip` on the prototype with that reason. `reference/proto-shim.js` is not edited.

| File | Runs | What it checks |
| --- | --- | --- |
| `e2e/t8-picker.spec.ts` (+ `e2e/t8-helpers.ts`) | `pnpm e2e` | the Save flow in the browser build (replaces the Save picker tests); the R2-2 pick tests and the approval/grants tests unchanged |
| `e2e-electron/t8-picker.spec.ts` | `xvfb-run -a pnpm e2e:electron` | the same in Electron: one window only, Shared and This PC saves, Jolt started later, security checks |
| `reference/specs/t8-picker.spec.ts` (+ `reference/t8-helpers.ts`) | `pnpm ref` | save tests on the app (skipped on the prototype, reason above) |
| `test/contract/r2-3-save.contract.test.ts` | `pnpm test` | the fake Agent's `/save` takes `folder` |
| `src/native/picker.test.ts`, `src/native/requests.test.ts`, `src/picker/requests.test.ts` | `pnpm test` | the main process: no window for any mode, `answerSave`, `resolveSave`, the IPC |
| `../client/test/client.test.ts` | `cd ../client && pnpm test` | `save` sends `start` when given |
| `test/reference-host/host.ts` | imported | `startSave` / `saveSnip` take `start` |

## 1. Request and answer (kit, Agent)

- `@netting/jolt-client` `SaveArgs.start?: string`: sent in the body of `POST /v1/jolt/save` only when given (same meaning as `PickRequest.start`: a Shared path or `<pc>:/…`). The fake Agent lists it in `GET /v1/jolt/requests` unchanged.
- **`POST /v1/jolt/requests/:id/save` gains an optional `folder`** (A, the Jolt-facing call, no token): `{name, scope: "shared"|"local", folder?}`.
  - `folder` absent: as T8 (Shared `/Inbox`, Local `<root>/Jolt`).
  - `scope: "shared"`: `folder` is a Shared path (`/Snips/Notes`; `/` is the root). Empty, `.` or `..` segments or a relative path: 400 `bad_path`, the request stays open. A folder that does not exist is created (A).
  - `scope: "local"`: `folder` is an absolute OS path that must be, after `realpath`, a folder inside the Local root (the root itself included): anything else (outside the root, a link, a protected folder, a relative path) is 403 and nothing is written, the request stays open. Created if missing inside the root (A).
  - `name` is checked as T8 (400 `bad_name`, never rewritten); a taken name gets ` (2)`, ` (3)`… before the extension **in that folder**, nothing overwritten; the Item's `sourceApp` is the host's, `path` is `<folder>/<final name>` (Shared) or the OS path (Local); the answer is the T8 save `PickResult` and also the host's answer; the log gets one `save` entry as before.
  - Grants do not apply (A, ISSUES 21): the user chose the folder, the host's content is not a PC file (not a J8 path).

## 2. The save tab (the page)

- A `save` request (Electron: from the Agent's queue at start, `jolt.pick.requested`, every stream reopen; browser build: the page, the same way) opens a **new folder tab** in front exactly like a pick (`R2-2-CONTRACT.md` section 2: `data-request-id`, `state().tabs[i].request`, the main window shown and focused, no window, `?picker=<id>` shows the normal app). Its folder is `start` if the request has one and it can be listed, else Shared **`/Inbox`**; **Jolt creates `/Inbox` when it is missing** (A) and, if that fails, opens the Shared root. A `start` that does not exist or cannot be listed opens the Shared root (as a pick, A).
- `state().request` = `{ id, host, mode: "save", accepts }` (`accepts` = the request's `accept` list, `[]` for a kit save). `tabs[i].request` as a pick. Pick and save tabs live side by side; switching tabs switches the bar, `state().request` and the buttons.
- The whole app works as usual in the tab: the user browses Shared (and its subfolders), This PC, Other devices, archives; **Save here always means the folder that is on screen** (`state().activePath`).
- **No dimming**: no `data-accepted` anywhere in a save tab. **No Open in <Host>** of any kind (`req-open`, `open-in-host`, `clip-action-open-in-host` all absent).

## 3. The bar in save mode (test ids; roles and names as written)

| Test id | Element |
| --- | --- |
| `req-bar` | the orange bar above the columns (as R2-2), `data-mode="save"`, `data-request-id`, `data-host`; its text contains `Save from <Host>` (`<Host>` capitalised: Collide, Shatter, Frag) and **not** `Opened from` |
| `req-name` | text input, accessible name **Name**, value = `saveAs.name` when the tab opens; the user edits it; Enter in it presses Save here when that is enabled (and does nothing when it is not) |
| `req-save` | button **Save here** |
| `req-cancel` | button **Cancel** |
| `req-selection` | text `Saving into <address-title>`, where `<address-title>` is the text of the `address-title` element of that tab (`Inbox`, `Documents`, `Shared · Netting` at the root, an archive's name…); follows the folder on screen |
| `req-reason` | present (visible, one line) **only while Save here is disabled**, absent otherwise; its text says why, with these words (case-insensitive): Other devices: `another device`; inside a .jolt or .zip: `.jolt or .zip`; Shared offline: `offline`; a name that is empty or unsafe: `name` |

**Save here is enabled only when** the name is safe (`safeFileName` of T8: empty, `.`/`..`, separators, `: * ? " < > |`, control, zero-width or bidi characters, a trailing dot or space, a Windows device name alone or before an extension are not) **and** the folder on screen is a Shared folder while Netting is reachable, or a This PC folder. It is **disabled, with `req-reason`**, when the folder on screen is on **Other devices**, **inside a .jolt or .zip** (`state().archive` is not null), when it is in **Shared while Netting is offline** (the pill is not connected), or when the name is unsafe. Going to a folder that allows it enables it again. (This PC "offline" cannot happen: the page and the Agent are one; the browser fakes cannot stop it, so it is not tested.) The same rule holds for the Enter key and the button; a disabled button sends nothing.

## 4. Answers

- **Save here** writes the host's bytes through the Agent's `/save` with `folder` = the folder on screen (Shared path, or for This PC the OS path of the folder below the Local root) and the typed name; answers the host with the result (T8's save `PickResult`: the new Item). The tab closes at once (gone from `state().tabs`, `state().request` null). A second press while the answer is in flight sends nothing more (the host sees one answer, one file, the page no error). A failure (the Agent refuses, Netting drops) shows a `role="alert"` and the tab stays open with the bar (A).
- **Cancel**, the tab's ✕ **Close tab**, and a host-side close (`jolt.pick.closed`) behave as in R2-2: cancelled (nothing written) / nothing sent. Closing the window or quitting is not a cancel.
- A name already taken in the folder: the file is saved as `<name> (2).<ext>` (then `(3)`…); the Item says so; nothing is overwritten.
- Grants, the approval prompt and the J8 rule are unchanged: a save into a folder the host holds no grant for works (the user chose it); `put` still refuses it (403 `not_granted`); the J8 key-file dialog and log are **never** involved in Save here, whatever the name or content (ISSUES 21).

## 5. Main process (Electron) and the page's other route

`src/native/picker.ts` `createPickerHost(deps)` **opens no window for any mode**: `PickerHostDeps` has no `openWindow` and no `closeDelayMs`; `PickerHost` has no `call`, no `isPickerSender`; `PICKER_METHODS`, `CLOSE_DELAY_MS`, `PickerWindow`, `window.jolt.picker` (channel `jolt:picker-call`), `PICKER_ONLY` and the `picker.call` IPC handler are gone (`BRIDGE_KEYS` loses `"picker"`). (A) names:

| Name | Meaning |
| --- | --- |
| `deps.onRequest(req)` | called once for every new request of **either mode** (replaces `onPickRequest`: show the main window); `deps.onRequestsChanged()` as before |
| `host.requests()` | the open requests of both modes (`mode` tells them apart) |
| `host.answerPick(id, refs \| null)` | a pick's references as R2-2; **`null` cancels a request of either mode**; refs for a save request throw |
| `host.answerSave(id, {name, loc})` | Save here: `loc` is a Shared path (`/Snips`) or a This PC folder (`pc-1:/Documents`). The host checks and looks everything up itself (below), POSTs `/save {name, scope, folder}` once, and resolves when the Agent has answered. A second call while one is in flight sends nothing |
| `resolveSave(req, {name, loc}, deps)` (`src/picker/requests.ts`) | the pure check: returns `{name, scope: "shared", folder}` or `{name, scope: "local", folder: <OS path>}`; throws a sentence for: a request that is not a save, an unsafe name (`safeFileName`), a `loc` that is not a location, `.`/`..` segments, **another PC's folder**, a Shared path with a segment ending `.jolt` or `.zip` (any case, A), a folder that cannot be listed (`deps.listShared` / `deps.local.list` throws). The OS path comes from the Local root (`osPath(root, rel)`), never from the page. The Shared root `/` is allowed |
| IPC `requests.answer` (`jolt:requests-answer`) | `(id, null \| refs[] \| {name, loc})`: null/array go to `answerPick`, an object to `answerSave`; main window only (an untrusted frame is refused, as every channel) |
| `httpRequestSource` (browser build) | `list()` returns pick **and** save requests; `answerSave(id, {name, loc})` does the same checks with the page's own listings and POSTs `/save` |

The security rules of T8 section 4 / ISSUES 19 item 8 carry over to this route: the page never names a path of this PC (only a `<pc>:/…` location the main process resolves), never a request it does not own, and the name is refused, never rewritten.

## 6. What the T8 tests of the retired window become

| Old (T8) | Now |
| --- | --- |
| Save picker window, title `Jolt — save for …`, always on top, `picker-*` ids, Local / Shared buttons | the save tab and bar above; Local = browse to a This PC folder, Shared = a Shared folder |
| Esc cancels the Picker | Cancel / ✕ / host close (R2-2) |
| window may use only its own request; a picker window is refused every other channel; an answer may only choose a listed card | `answerSave`/`answerPick` accept only an open request of the right mode; every location and name is checked by the host; `requests.answer` refuses an untrusted frame |
| `pickerTitle`, `saveNameOk`, card/entry model tests | gone with the Picker page; `safeFileName` (`src/clipboard/saveName.ts`) has its own tests |
| `?picker=` page | the normal app; `picker`, `picker-done`, `picker-gone` never exist |

## 7. Open points for Grant (A)

(1) `/Inbox` is created by Jolt when a save request without `start` opens (a side effect on Shared). (2) A segment ending `.jolt`/`.zip` is taken as an archive, so a real folder with such a name cannot be saved into. (3) A Local `folder` for `/save` is an OS path (the page never sends one; the main process computes it). (4) `req-selection` text `Saving into <folder>` is the tests' wording.
