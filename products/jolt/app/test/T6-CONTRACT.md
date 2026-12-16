<!-- SPDX-License-Identifier: AGPL-3.0-only -->
> R2-5 renames the visible section names and moves Clear (see `R2-5-CONTRACT.md`): `Pinned · on Netting · N`, `This PC · N` (`data-section` stays `recent`), `Other PCs · N`, new empty texts, Clear in This PC's header, select name `Filter by PC`. Everything else here is unchanged.
# T6 contract the tests demand (Lydia)

The Coder (Hrongar) implements exactly this; the tests are the definition of done and are never edited by the Coder. Anything marked (A) is a choice the tests made where the SPEC, the ticket and the prototype are silent. Sources: `../../tickets/T6.md`, `../../README.md` "Prototype layout" (Clipboard column), `../../SPEC.md` screen 3 "Clipboard history panel", "Data model" Clip, "Security" (masked/blocked), J2, J5, J7; the prototype `../../design/prototype/index.html` (`clipHtml()`, read only); the filter `../../clip-filter/test/CONTRACT.md` (the Agent applies it; Jolt only displays results); the style of `T3-CONTRACT.md`.

Tests (all written first, none can pass before T6 is built):

| File | Runs | What it checks |
| --- | --- | --- |
| `reference/specs/t6-clipboard.spec.ts` (+ `reference/t6-helpers.ts`) | `pnpm ref` (prototype, then app) | sync switch, filters All/Text/Images/Code in order, Pinned above Recent, row anatomy (PC · app · time), actions Copy/Pin/Save to Shared on a selected row, type filters + `state().clips`, sync toggle, collapse to a 44 px strip and back |
| `e2e/t6-clipboard.spec.ts` (+ `e2e/t6-helpers.ts`, `e2e/fakes-control.ts` `agentClips`, `e2e/global-setup.ts` `POST /agent/capture`) | `pnpm e2e` (browser, T2 fakes) | live capture within 1 s, newest first, Agent-side delete, no cut at 10 (J5), anatomy, filters by type / device / app, Copy, Save to Shared, Delete, Clear, stubs for the four reasons, content never reaches the page, defence in depth against a buggy Agent, Pin disabled, sync switch, collapse, offline (J2), `state().clips`, phone width |
| `e2e-electron/t6-clipboard.spec.ts` | `xvfb-run -a pnpm e2e:electron` | live capture, Copy through the bridge (hook), a masked clip's content never crosses IPC (hook), Delete and Clear, Save to Shared through the main process |
| `src/clipboard/filters.test.ts`, `saveName.test.ts`, `stub.test.ts`, `time.test.ts` | `pnpm test` | pure logic, section 5 |
| `test/T6-proto-shim-additions.js.txt` | | the shim code that gives the prototype the same test ids and `state().clips` (section 6) |

## 1. Test ids, roles and names

Both targets (prototype and app; the shim adds the ids to the prototype's DOM at runtime, never editing the prototype). Everything inside `col-clipboard`.

| Where | What |
| --- | --- |
| Sync switch | `data-testid="clip-sync"`, a `<button>` named **Sync clipboard across devices** with `aria-pressed` (`"true"` at start; not `role="switch"`: the prototype's is a button); the text beside it starts `Clipboard sync across` (A: then the PC names) |
| Type filters | `data-testid="clip-filters"` holding exactly four `<button>`s, in DOM order, named exactly **All**, **Text**, **Images**, **Code**, each with `aria-pressed` (`"true"` on the one in force: All at start, only one at a time) |
| Sections | `data-testid="clip-section"` with `data-section="pinned"` then `"recent"` (DOM order, Pinned above Recent); visible text exactly `Pinned · N` and `Recent · N` where N = the rows of that section after the filters (the prototype's text). An empty Pinned shows `No pinned items.`; an empty Recent shows `Nothing recent.` |
| Rows | `data-testid="clip-row"`, one per clip shown, in the section it belongs to (a flat list under its header is fine: DOM order is what counts), with `data-clip-id` (`Clip.id`), `data-section` (`pinned`/`recent`), `data-kind` (`text`/`image`/`code`/`file`: section 5 `clipKind`), `data-type` (`Clip.type`; app only), `data-status` (`clean`/`masked`/`blocked`; stubs also `data-reason`: the `filter.reason`; app only), `aria-selected` (`"true"` on the one selected row, else `"false"`) |
| Row text | `clip-text` (the clip's `preview`, as the Agent gave it: text, markdown, code; absent on images and stubs), `clip-thumb` (an `<img>` of the clip's blob; images and snips that are clean; absent on stubs), `clip-stub` (stubs only: the text of `stubText`, section 5), `clip-type` (app only: `Text`, `Markdown`, `Image`, `Code`, `File` or `Snip`: the type, with `Code` for text detected as code) |
| Row meta | `clip-meta`: its text reads `<PC> · <app label>` then the time (`pc-2 · Claude Code 3 min`; the prototype's text nodes touch, the app puts a space). App: three children `data-field="device"` (the PC's name), `"app"` (the label of `src/explorer/appLabels.ts`), `"time"` (`relativeTime`, section 5), and the time is a `<time datetime="<Clip.capturedAt>">`. Every row has one, stubs too. **Clicking `clip-meta` (or anywhere on the row outside a button) selects the row**; clicking the selected row again deselects it; one row at a time |
| Row actions | **Only on the selected row** (as the prototype). Each is a `<button>` with an accessible name and `data-testid`: **Copy** `clip-action-copy`, **Pin** `clip-action-pin` (**Unpin** when pinned, T7), **Save to Shared** `clip-action-save`, **Delete** `clip-action-delete` (app only; the prototype has none), in this order. A stub has **only Delete** (no Copy, no Pin, no Save to Shared button at all) |
| Collapse | the T1 `collapse-clipboard`; while collapsed no row or filter is visible (hidden or unmounted) and the column is 44 px wide |

App only:

| Where | What |
| --- | --- |
| Device filter | `<select>` (role combobox) named **Device**, `data-testid="clip-device-filter"`, beside the type filters (above the first section, within 120 px of them). First option **All PCs**, then one option per PC that has a clip in the list, labelled with its name (`Device.name`, `pc-2`; the id when the name is unknown), in order of first appearance (newest first). (A) |
| App filter | the same for **App**, `data-testid="clip-app-filter"`; first option **All apps**, then the app labels (`Claude`, `Claude Code`, `Other app`…) of the clips in the list |
| Clear | a `<button>` named exactly **Clear**, `data-testid="clip-clear"`, in the column header; `disabled` while there are no clips (A) |
| Clear dialog | `role="dialog"` (`aria-modal`), accessible name **Clear clipboard history**, text saying it removes this PC's clipboard history, buttons **Clear all** and **Cancel**; `Escape` = Cancel; nothing is sent to the Agent before **Clear all** |
| Toasts | `role="status"` (the T3 toast): Copy `Copied to this PC's clipboard`; Save to Shared `Saved to Shared / Inbox` (+ the file name is fine); the switch `Clipboard sync on` / `Clipboard sync off · copies stay on this PC`. A failed Save/Delete/Clear is a `role="alert"` toast (A) |

## 2. `window.__jolt.state()` (additions to HOOK.md; `version` stays 1)

`clips: { count: number; filter: "all" | "text" | "images" | "code" }`, exactly these two keys.
- `count` = the number of `clip-row`s the panel holds after the filters (Pinned + Recent, stubs included), **also while the column is collapsed**, and it follows live captures and deletes.
- `filter` = the type filter in force. The device and app filters are not part of the state.
- Update `reference/HOOK.md`.

## 3. Behaviour in the browser build (no `window.jolt.clipboard`; the page's own Agent client on `?agent=`)

- **Source**: `GET {agent}/v1/clips` at start (and again when the event stream reopens), then the Agent's `GET /v1/events`: `clip.captured {clip}` adds the clip (a clip with a known id replaces it), `clip.deleted {id}` removes it. A capture shows within **1 s** of the Agent emitting it, also while Netting (core) is unreachable and while the column is collapsed. Rows are `newestFirst` (by `capturedAt`, not arrival). The page cuts nothing: 12 clips from the Agent are 12 rows (J5: the limits are the Agent's).
- **Filters** (`filterClips`, section 5): type, device (a `deviceId`), app. A masked/blocked stub keeps its type for the Text and Images filters and is never Code. A `file` clip shows under All only.
- **Copy** (clean clips): text, markdown and code write the clip's whole `content` (not the 200-character preview) with **`navigator.clipboard.writeText(text)`**; an image or snip writes its PNG with **`navigator.clipboard.write([new ClipboardItem({ "image/png": blob })])`**, the blob read from `GET /v1/clips/:id/blob`. The e2e replaces both functions by recorders (`e2e/t6-helpers.ts`, `RECORDER`: the real clipboard is not touched, so no permission or focus is needed), so Copy must call exactly these two and nothing else (no `document.execCommand`, no other `navigator.clipboard` method) and send no write request. Then the toast of section 1.
- **Save to Shared** (clean clips with `canSaveToShared`): through the T3 `SharedApi` in both builds. (1) `/Inbox` is created when absent (A: the prototype's "Saved to Shared / Inbox"; the fake core's seed has no Inbox); (2) the folder is listed and `saveFileName(clip, names)` picks the name; (3) the bytes are the UTF-8 of `content` exactly (text, markdown) or the blob (image, snip); (4) `PUT /Inbox/<name>` without `ifVersion`, and on a 409 the folder is listed again and it is tried once more with the next free name (A). The history is not changed. **Disabled** (`disabled` on the button) while Netting is unreachable (J2); never present on a stub.
- **Delete** (any clip, stubs too): `DELETE /v1/clips/:id`, no confirmation; the row leaves within 1 s (the page may remove it at once or on `clip.deleted`).
- **Clear**: the dialog first; **Clear all** sends `DELETE /v1/clips` once; **Cancel** and `Escape` send nothing.
- **Pin**: `disabled` (real attribute) until T7, a `title` saying so is fine; a click does nothing, sends nothing. Pinned is always empty in T6 (`Pinned · 0`).
- **Sync switch**: toggles `aria-pressed` and shows the toast; it sends nothing in T6 and changes no row (A: its effect on other PCs comes with T7).
- **Device names**: `SharedApi.devices()` / `thisDevice()` (T3); a clip's PC is `Device.name` of its `deviceId`, the id when unknown.
- **Offline (J2, criterion 7)**: with the fake core stopped (pill `unreachable`) this PC's clips stay listed and live, Copy and Delete work, **Save to Shared and Pin are disabled**; after the core returns Save to Shared is enabled again within 5 s.
- **Phone width**: the page loads at 390 px wide with clips and does not scroll sideways (ISSUES 15: the column may be hidden there, A).

### What never reaches the page (SPEC "Security", J7, criterion 4)

- A masked or blocked clip is a **stub**: type, time, PC, app, reason, nothing else. **No request is ever made about it except its `DELETE`**: no `GET /v1/clips/:id`, no `/blob`, no Save, no Pin, no Pull, no Copy (the e2e checks that no request URL contains a stub's id).
- The page also **drops `content`, `blobRef` and `preview` from every non-clean clip as it receives it** (list answer and `clip.captured`), keeping the empty string for the preview, and renders only `stubText(filter)`. The e2e proves this with a hostile Agent: the fake Agent seeded with a secret in `preview` (the T2 schema allows it, section 7) and a `page.route` that adds `content`, `blobRef` and `preview` to every non-clean clip of the list answer: the secret must be nowhere in the page's text or markup (`outerHTML` + `innerText`), and no blob request is made for a stub.
- The rule id (`filter.rule`) is never shown.
- A clean image's blob is requested (thumbnail, Copy, Save), and only that.

## 4. Electron: the bridge `window.jolt.clipboard` and the main-process hooks

Preload (`electron/preload.cjs`, typed in `src/native/bridge.ts`; every argument checked in the main process; channels start with **`jolt:clipboard-`**; the page never sees the Agent's address):

```ts
clipboard: {
  /** GET /v1/clips through the main process. Non-clean clips are stripped to the stub in the MAIN process: no content, no blobRef, preview "". */
  list(): Promise<Clip[]>;
  /** clip.captured (the clip, stripped the same way) and clip.deleted from the Agent's event stream. Returns the unsubscribe function. */
  onChanged(cb: (e: { type: "captured"; clip: Clip } | { type: "deleted"; id: string }) => void): () => void;
  /** The content of ONE CLEAN clip: { text } for text, markdown; { mime: "image/png", base64 } for image, snip (the Agent's blob). Rejects for a masked or blocked clip and for an unknown id, without asking the Agent about a masked one (the main process knows the status from the list). */
  content(id: string): Promise<{ text: string } | { mime: string; base64: string }>;
  /** Copy: the main process hands this to Electron's clipboard (writeText, or writeImage of the PNG). Rejects any other shape. */
  write(p: { kind: "text"; text: string } | { kind: "image"; mime: "image/png"; base64: string }): Promise<void>;
  delete(id: string): Promise<void>;   // DELETE /v1/clips/:id
  clear(): Promise<void>;              // DELETE /v1/clips
}
```

Rules: Copy of text = `write({ kind: "text", text: clip.content })`; Copy of an image = `content(id)` then `write({ kind: "image", mime: "image/png", base64 })`; Save to Shared = the same `content(id)` (for images) and the existing `window.jolt.shared.call` (`list`, `mkdir`, `put`); a stub's id is never passed to `content`. Delete and Clear are the bridge's `delete` and `clear`, not the page's `fetch`.

`globalThis.__joltMain` additions (`JOLT_E2E=1`, unpackaged, functions on the frozen hook like `setNextPick`; HOOK.md):

| Field | What |
| --- | --- |
| `lastClipboardWrite()` | `null` until a write; then a copy of what the main process last handed to Electron's clipboard: `{ kind: "text", text }` or `{ kind: "image", mime: "image/png", base64 }` (the base64 of the bytes written, equal to the Agent's blob) |
| `clipboardIpcLog()` | a copy of the log of **every reply to a `jolt:clipboard-*` invoke and every `jolt:clipboard-*` message the main process sent to the page**: `{ channel: string; json: string }[]`, `json` = `JSON.stringify` of exactly the value that crossed. The e2e reads it to prove that nothing of a masked clip but its stub crossed. Entries are recorded only with this hook enabled |

## 5. Pure modules (Vitest; the Coder puts the logic here and the UI calls it)

All immutable (inputs never changed), types from `../contract`. SPDX `AGPL-3.0-only`.

**`src/clipboard/filters.ts`** — `TypeFilter = "all" | "text" | "images" | "code"`; `TYPE_FILTERS` (that order); `ClipFilters = { type: TypeFilter; deviceId: string | null; app: SourceApp | null }`; `NO_FILTERS = { type: "all", deviceId: null, app: null }`; `ClipKind = "text" | "image" | "code" | "file"`; `isCode(clip): boolean`; `clipKind(clip): ClipKind`; `filterClips<T extends Clip>(clips, filters): T[]` (new array, input order, all three must match); `newestFirst<T extends Clip>(clips): T[]` (by the instant of `capturedAt`, stable for equal times); `clipDevices(clips): string[]` and `clipApps(clips): SourceApp[]` (distinct, first appearance, stubs included).
- `clipKind`: `image`, `snip` -> `image`; `file` -> `file`; `text`, `markdown` -> `code` when `isCode`, else `text`. A masked/blocked stub keeps its type's kind and is never `code`. Filters: Text = kind `text`; Images = kind `image`; Code = kind `code`; All = everything (a `file` clip shows under All only).
- **`isCode` (A)**, only for a **clean** `text`/`markdown` clip with non-blank `content` (never the preview; never a stub, even if it carries content): true when `content` has a **fence line** (`^\s{0,3}(```|~~~)` on any line), or at least **two of these four signals** (each counts once): (1) a line that starts, after indentation, with `const `, `let `, `var `, `function ` or `function(`, `class `, `import `, `export `, `def `, `return `, `async `, `await `, `public `, `private `, `static `, `interface `, `enum `, `package `, `using `, `#include`, `SELECT `, `INSERT `, `UPDATE `, `DELETE `, `CREATE `, `if (`, `for (` or `while (` (case as written); (2) a line that ends with `;`, `{` or `}`; (3) one of `=>`, `===`, `!==`, `&&`, `||`, `->`, `::`, `==`; (4) a call `name(…)` with the `(` directly after an identifier (`foo(bar)`, not `foo (bar)`). The tests pin the examples in `filters.test.ts` (the prototype's `const accept = …;`, a JS function, SQL, Python, `import … from "y";`, fenced markdown; not code: `tailscale up --login-server https://…`, `Jolt flame #E25822`, `headscale nodes list`, prose with keywords or one lone signal such as `Meeting notes {draft}` and `call foo(bar) later`, unfenced markdown).

**`src/clipboard/stub.ts`** — `isStub(clip): boolean` (`filter.status !== "clean"`, so an unknown status is a stub: fail closed); `stubText(filter): string | null`: `null` for `clean`, else `Blocked: looks like a key` (`secret-pattern`), `Blocked: private` (`os-private`), `Blocked: private app` (`app-denylist`), `Blocked: too large` (`size-limit`), and plain `Blocked` for a missing or unknown reason or status. Masked and blocked read alike; the rule id is never in the text. (A: the wording; the ticket gives "Blocked: looks like a key" and "Blocked: private".)

**`src/clipboard/saveName.ts`** — `SAVE_FOLDER = "/Inbox"`; `saveFileName(clip: Pick<Clip, "type" | "content" | "capturedAt">, taken?: Iterable<string>): string`; `canSaveToShared(clip): boolean`.
- Extension: `.md` for markdown, `.png` for image and snip, `.txt` for everything else (text and code).
- Stem for text and markdown: the **first non-blank line** of `content`, trimmed; for markdown a heading mark `^#{1,6}\s+` is dropped (a text clip keeps its `#`); every run of `\ / : * ? " < >` `|` and control characters (U+0000–U+001F) becomes one space; spaces squeezed; cut to **60 characters**; leading and trailing spaces and dots removed (so `../../etc/passwd` is `etc passwd`). An image or snip is always named by time.
- **Fallback** when the stem is empty (or is a Windows reserved name, whole and case-insensitive: `CON PRN AUX NUL COM1–9 LPT1–9`; `COM10` and `console log` are fine): `clip-YYYYMMDD-HHmmss` from `capturedAt` **in UTC** (`2026-12-13T14:05:09.123Z` and `2026-12-13T23:05:09+09:00` are both `clip-20261213-140509`); a date it cannot read gives `clip-` plus something safe, never a throw.
- **Taken** names (case-insensitive, any iterable, compared with the whole `stem + ext`): `name (2).ext`, `name (3).ext`… (A).
- The result never has a separator, a Windows-forbidden or control character, a leading or trailing space or dot in its stem, and is never empty.
- `canSaveToShared`: true for a clean `text`/`markdown` clip **with `content`** and a clean `image`/`snip`; false for `file` (A: not in Run 1), for a text clip without content, and for every masked, blocked or unknown-status clip.

**`src/clipboard/time.ts`** — `relativeTime(iso: string, now: number | Date): string` (A): under 60 s (and any time in the future) `now`; `N min` up to 59; `N h` up to 23; from 24 h to under 48 h `Yesterday`; then `N d`; a date that cannot be read gives `""`.

## 6. Reference spec and the prototype shim

`test/T6-proto-shim-additions.js.txt` is the code Lydia ran `reference/specs/t6-clipboard.spec.ts` with against the prototype (all 8 tests pass there: `pnpm ref:prototype t6`). Append it to `reference/proto-shim.js` (it wraps the base `state()`, which already has the T1 and T3 fields, and re-freezes `window.__jolt`; the file has a `.txt` extension only so that ESLint does not lint it as app code). It adds the ids of section 1 and `state().clips` from the prototype's DOM: `data-kind` is `image` for a row with an `<img>`, `code` for `.tx.code`, else `text`; `count` is the number of `.ci`; `filter` the lower-cased pressed filter button. It never edits `design/prototype/index.html`.

The reference spec's app project does not use the harness's shared fakes (their Agent cannot be seeded from a spec): each test starts its own fake core and Agent on free ports, captures five clips (`APP_SEED` in `reference/t6-helpers.ts`: text, markdown, image, code, text) and opens the app on `?agent=<that Agent>`. The Pinned section is empty in the app (T7) and holds three clips on the prototype, so the spec checks structure and counts, never the prototype's sample data.

## 7. What the fakes do and do not do (`test/fakes/*`, not edited by Lydia)

Nothing is required for the tests above. Findings:
- **The fake Agent keeps no content for a masked or blocked clip: `capture()` refuses it** (`ClipSchema` refine: a non-clean clip with `content` or `blobRef` throws). The e2e checks this through `POST /agent/capture` (`ok: false`) and that the Agent's history holds no such clip. That is the fake doing its job, not a bug.
- **Gap (A, for the Planner/Coder): `ClipSchema` still lets a `preview` through on a masked or blocked clip** (it only refuses `content` and `blobRef`), and so does the fake's `GET /v1/clips` and `clip.captured`. SPEC says "only the stub (type, time, device, app, rule id) is kept". The page must not show it (section 3, tested with a secret in `preview`), but the Agent contract should say `preview` is `""` for non-clean clips (`.refine(c => c.filter.status === "clean" || c.preview === "")`). If that refine is added, tell Lydia: the two tests that seed a leaking preview through `capture()` (`e2e/t6-clipboard.spec.ts` "a buggy Agent…" and "the stub that arrives live…", `e2e-electron/t6-clipboard.spec.ts` "never crosses the bridge") then need the leak injected by `page.route` / the main-process hook instead, and `src/contract/schemas.test.ts` gets a case.
- `capture()` accepts any `deviceId` (the real Agent lists only this PC's clips; other PCs' clips come with Pull, T7). The tests use `dev-2` and `dev-3` clips so that the device filter has something to narrow (A); a PC's name comes from the fake core's `/v1/devices` (`pc-1`..`pc-3`).
- `GET /v1/clips` has no default `limit`; Jolt sends none.
- Test-side only: `e2e/global-setup.ts` gains `POST /agent/capture` on the control server (the fake Agent lives in that process) and `e2e/fakes-control.ts` the `agentClips` helper (`capture`, `list`, `remove`, `clear`). Every T6 e2e test starts with `DELETE /v1/clips`.

## 8. Expected failures, open points for Grant (A)

- `pnpm ref:prototype`: the 8 T6 tests pass on the prototype once the shim additions are merged; without the merge they fail (no ids). The known T1 (ISSUES 5) and T3 (ISSUES 13) failures are unchanged. Differences the spec tolerates: the prototype's Pin works (the app's is disabled until T7); it has no Delete, Clear, device or app filter, stub rows or live updates; its sample clips have three pinned.
- (A) summary: `Pinned · N` / `Recent · N` header text (the prototype's); actions only on the selected row (the prototype's); the sync switch is a button with `aria-pressed` and does nothing in T6; device and app filters are selects next to the type filters; Save to Shared goes to `/Inbox` and names files by `saveFileName`; `file` clips cannot be saved; the stub wording; `isCode`'s two-signal rule; `relativeTime`'s steps; the toast wording; Clear's dialog (disabled when empty); the Electron bridge shape and the two `__joltMain` hooks; filters reset when their device or app has no clip left (not tested).
- Not tested (no ticket text): the collapse state across restarts (the ticket and ISSUES 7 say in memory only), Pin and Pull (T7), sync across PCs, history limits on the Agent's side (D21 is the Agent's), thumbnails of large images, drag of a clip into the file area.
- Run: `pnpm test`, `pnpm ref` (needs the shim merge), `pnpm e2e`, `xvfb-run -a pnpm e2e:electron`.
