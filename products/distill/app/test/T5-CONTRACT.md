<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T5 contract: what the tests need (Lydia, Team A)

Written before the code, for the Coder. The ticket (`../../tickets/T5.md`) is the source; where it is silent the choice is marked **(A)**, the smallest that fits. If an (A) looks wrong, put a row in `ISSUES.md`; do not edit the tests. Paths are relative to `products/distill/app/`. Invented names only.

## Tests
| File | Runs | Covers |
| --- | --- | --- |
| `test/t5-autosave.test.ts` | `pnpm test` | debounce, no write when unchanged, dirty, flush, in-flight save, failed save |
| `test/t5-save.test.ts` | `pnpm test` | first save (id, created, updated, file name from the title), later saves (`updated` only), unknown keys byte for byte |
| `test/t5-assets.test.ts` | `pnpm test` | `paste-YYYY-MM-DD-HHMM[-n].png`, dropped file names, `.assets` folder, embed text |
| `test/t5-stats.test.ts` | `pnpm test` | word count, "Saved HH:MM" |
| `e2e/t5-editor.spec.ts` | `pnpm e2e` | the editor, tabs, autosave timing (measured), live preview, Source, toolbar, paste/drop, rename, external change; on the fake bridge |
| `e2e-electron/t5-editor.spec.ts` | `xvfb-run -a pnpm e2e:electron` | the same facts on a real temp Local library: mtime against the last key, bytes, no temp file, the real watcher |
| `reference/specs/t5-editor.spec.ts` | `pnpm ref` | layout of the editor screen on `Main.dc.html`, then on the app (`reference/SPECS-T5.md`) |
| `e2e/t5-round2.spec.ts` | `pnpm e2e` | round 2 (review r1): tab close with a failed save or a conflict, CRLF, concurrent pastes, JPEG/WebP names, partial drop |
| `e2e-electron/t5-round2.spec.ts` | `xvfb-run -a pnpm e2e:electron` | round 2: close/quit flush, CRLF bytes on disk |
| `test/t5-ipc-rename.test.ts` | `pnpm test` | round 2: IPC `rename` only to `.md` |
| helpers, not tests | | `test/t5-fixtures.ts` (invented notes, PNG maker), `test/t5-fake-bridge.ts` (in-memory bridge + handle), `reference/t5-fixture.ts`, `reference/t5-design-shim.ts` |

No new dependency is named by a test. The ticket's CodeMirror 6 packages and `@lezer/markdown` are pre-approved in `PLAN.md`; the tests only use the DOM, so any editor that meets this contract passes.

## New modules (Vitest imports them by these paths and names)
```ts
// src/editor/autosave.ts
export const AUTOSAVE_DELAY_MS: number                 // (A) 200..900: not a write per key, and write + disk fit in the 1 s budget
export interface Autosave {
  change(text: string): void       // the editor's text now. Equal to the saved text => not dirty, timer cleared, never a save
  readonly dirty: boolean          // true from a change until its save has finished (or the text is back to the saved one)
  flush(): Promise<void>           // dirty: cancel the timer and save now, resolve after it; clean: resolve, no save
  markSaved(text: string): void    // the text on disk is now `text` (reload, Keep mine, rename): not dirty by itself
  dispose(): void                  // drop the timer; no save
}
export function createAutosave(opts: { initial: string; save(text: string): Promise<void>; delayMs?: number }): Autosave
```
Trailing debounce on `setTimeout` (the e2e freezes `Date` with Playwright's `clock.setFixedTime`, which leaves timers alone; do not poll `Date.now()`). One save at a time: a change during a save is saved after it finishes, after the delay. A rejected `save` leaves it dirty, throws nothing out of the timer, and the next change tries again (the UI shows the error, T8 owns retries).

```ts
// src/editor/save.ts: pure, no disk
export interface SavePlan { bytes: Uint8Array; fileName: string }
export function prepareSave(input: {
  body: string                       // the editor's text: the note's body, WITHOUT front matter (A)
  current: Uint8Array | null         // the file's bytes as last read or written; null = never saved
  fileName: string | null            // "Pump skid notes.md" once saved
  now: string                        // ISO 8601 UTC, `new Date().toISOString()`
  makeId?: () => string              // default T2 newId
}): SavePlan | null                  // null = nothing to write
```
- `current === null`: empty body => `null`. Else T2 `stampForSave`: `id` (ULID), `created = updated = now`, body bytes exact after the front matter; `fileName = fileNameFor(titleOf(note, "Untitled.md")) + ".md"` (A: no heading => `Untitled.md`).
- `current` given: body equal to the file's body => `null` (not even `updated` changes). Else `setBody` + `stampForSave`: `updated = now`, `id` and `created` kept (added if missing), every other front-matter byte kept (unknown keys, comments), `fileName` unchanged.
- The editor holds the body only (A): the front matter is never shown in the editor (T6's Properties panel edits it) and is kept by `setBody`. Source view shows the same body, raw.

```ts
// src/editor/assets.ts
export function pasteImageName(now: Date, taken: Iterable<string>): string   // "paste-2026-12-12-0912.png"; local time; taken => "-0912-2.png", "-3" (A: the first has no number)
export function assetFileName(name: string, taken: Iterable<string>): string // other dropped files: own name, folder part and illegal characters removed, taken => "spec-2.pdf"; never empty
export function assetsFolderOf(notePath: string): string                      // "Projects/Pump.md" => "Projects/Pump.assets"
export function assetEmbed(notePath: string, assetName: string): string        // "![[Pump.assets/paste-....png]]" (A: Obsidian embed, link relative to the note's folder)
// src/editor/stats.ts
export function wordCount(body: string): number          // whitespace-separated tokens that hold a letter or digit (A); "#", "-", "---" are not words
export function formatWordCount(n: number): string       // "0 words", "1 word", "412 words"
export function savedLabel(d: Date): string              // "Saved 09:05", local time, 24 h
```

## The bridge (what the app calls; `src/platform/` + `electron/`)
The browser build has no disk, so the browser e2e injects `window.distill` (an object) before the app starts: `src/main.tsx` then runs the **desktop platform** over it. The Coder adds the T5 members to `Platform` (`src/platform/types.ts`), maps them in `desktop.ts`, makes `web.ts` throw "not available on web", exposes them in `electron/preload.cjs` and handles them in the main process over the T3 Local store (`createLocalStore` on the library's root; the main process must be able to run the TypeScript store, T3 ISSUES row). `library` below is a library id from `libraries()`.
```ts
window.distill.info(): Promise<{ kind: "desktop"; version: string }>                      // T1
window.distill.libraries(): Promise<LibraryView[]>                                           // T3; `notes` is refreshed on every call
window.distill.store = {
  list(library, folder): Promise<{ name: string; path: string; kind: "file" | "dir"; rev?: string }[]>
  read(library, path): Promise<{ bytes: Uint8Array; rev: string }>
  create(library, path, bytes): Promise<{ rev: string }>                  // makes parent folders; rejects "exists"
  write(library, path, bytes, { baseRev }): Promise<{ ok: true; rev } | { ok: false; conflict: true; serverRev }>
  rename(library, path, newName): Promise<{ path: string }>               // newName with .md; `<note>.assets/` goes along (T3)
}
window.distill.watch(library, cb: (e: { type: "create" | "change" | "delete"; path: string }) => void): () => void   // returns unsubscribe; own writes are not reported (T3)
```
A rejection is an `Error` whose message starts with the store error code and `": "` (`"exists: Pump.md"`, `"not-found: …"`; the codes of `StoreErrorCode`). Paths are library-relative with `/`. Bytes are `Uint8Array` and stored unchanged (a pasted PNG is not re-encoded). Everything the editor writes goes through `create`/`write`/`rename`: the e2e reads them (with times) from the fake. `libraries()` lists notes without `.assets` folders' files and hidden folders.

Where the app saves a new note (A): Ctrl+N creates it in the first reachable library's root (T4 adds the selected folder; new notes default to Shared once a Shared library is reachable). Opening a note = `read`, never `write`. `baseRev` = the rev of the last read or write of that file. A `conflict: true` result is the conflict path below, never a retry with a fresh rev.

## UI contract (test ids and names the e2e use)
| Where | Contract |
| --- | --- |
| Library list (T3 ids kept) | clicking a `note-row` opens the note in a tab, or focuses its tab if open (A); a note created or renamed shows as a `note-row` with its title-file name |
| `tablist` > `tab` | `role="tab"`, `aria-selected`; text = tab title; inside: `tab-close` (`aria-label="Close tab"`, in the DOM always) and, only while dirty, `tab-dirty`; `+` is `aria-label="New tab"` (opens an untitled note, A); `tab-conflict` slot is T8's |
| `editor` | the one contenteditable (`role="textbox"`) of the active tab, only one in the DOM at a time; takes focus when a tab opens or becomes active; `innerText` is what the user sees (hidden marks are not in it) |
| `editor-page` | wraps `editor`; the 680 px page column (`reference/SPECS-T5.md`) |
| `editor-toolbar` | `role="toolbar"`; buttons by accessible name: `Bold`, `Italic`, `Heading`, `Bulleted list`, `Task`, `Link to note`, `Insert image`, `Source view` (`aria-pressed`), `Distill`, `AI`, and disabled until T9/T12/T16: `Insert clip`, `Insert from Frag`, `Draw with pen`, `Record audio`. Clicking a button never takes focus or the selection out of the editor |
| `status-bar` | text has `Saved HH:MM` (local time of `lastSavedAt`; absent until a save) and `N words` of the body |
| `empty-view` | shown when no tab is open (T1) |
| rename question | `role="dialog"` whose name matches /rename/i, buttons `Rename file` and `Keep file name`; asked once the autosave of a changed title has landed (A), only when the note's title changed after it was opened or first saved (never because a file name differs from the title as found) |
| `changed-on-disk` | the banner of ticket item 7: text "Changed on disk", buttons `Keep mine`, `Load theirs` (A until T8) |
| `split*` | Ctrl+click on a link: either `data-testid="split"` (a real split) or `split-notice` (a stub that says so); the note stays open (A) |

Keys: `Ctrl+N` new note, `Ctrl+E` Source/live (per tab), `Ctrl+Tab` / `Ctrl+Shift+Tab` next/previous tab, wrapping (A), `Ctrl+Shift+T` reopen the last closed tab (a stack), middle click on a tab closes it. They work wherever the focus is. Closing a tab with unsaved text saves it first (`flush`).

## Editor behaviour the e2e checks
- Live preview: per line (A: a line is "on" when it holds the cursor or the selection), `**` `_` `` ` `` `==` `#` `[[ ]]` and `|target`, `> ` and `> [!note]` and `[ ]` / `[x]` and `![[ ]]` are not in `innerText` off the line and are in it on the line. Heading font larger than body; bold weight 600+; italic; code monospace; highlight has a background; task = a real `<input type="checkbox">` (clicking it rewrites that one `[ ]`/`[x]` and nothing else); `![[image]]` an `<img>` that has loaded (`naturalWidth > 0`); `![[Note]]` the other note's rendered text, `isContentEditable === false`.
- A click (no modifier) on the label of a `[[link]]` opens the target by file name in a new tab and makes it active; the current tab stays. Targets are found through `libraries()` notes (T6 does aliases, headings, autocomplete).
- Source: raw text of the body, no checkboxes or images, per tab, `state().tabs[i].view`. Neither toggling it nor switching tabs writes.
- Nothing is written for: opening, viewing, tab switches, Source, a change that leaves the text equal to the saved one.
- Autosave `AUTOSAVE_DELAY_MS` after the last change (trailing), so the file is complete **<= 1 s after the last key**: the browser e2e compares the fake's write time with the page's last `keydown`; Electron compares the file's mtime with it. The write is `create` for a new note (named from the title, `Untitled.md` if there is none; a taken name gets ` 2` (A)) and `write` with `baseRev` after that. A note's `.assets/` image (paste, drop, `Insert image`) first saves the note if it has never been saved.
- Paste: an image `File` on `clipboardData` (the e2e dispatches a `ClipboardEvent` with a `DataTransfer`) => `<note>.assets/paste-….png`, `![[<note>.assets/<file>]]` inserted exactly at the cursor, cursor after it. Drop (`DragEvent` with a `DataTransfer`): each file to `<note>.assets/<its name>`, an embed each. `Insert image`: a file chooser, the file by its own name. Other pasted text behaves as usual.
- External change (T3 watcher event on the open note's path): clean tab => reload text, `markSaved`, no banner, no write. Dirty tab, or a `conflict` result from `write` => `changed-on-disk`; nothing is written until a button is pressed; `Keep mine` writes my text with the new rev as `baseRev`; `Load theirs` takes the file's text and clears dirty. A delete event is not tested.
- Title renamed after the first save: the rename question above; `Rename file` = `store.rename` (assets go along), the tab's `path` and the library list update; `Keep file name` does nothing and does not ask again for that title.
- No console errors, no uncaught page errors (the Electron spec checks both).

## `__distill.state()` (version stays 1; fields added to `src/shell/refState.ts`, `reference/HOOK.md` updated by the Coder)
```ts
tabs: { id: string; path: string | null; title: string; dirty: boolean; view: "live" | "source" }[]   // in tab order; extra keys allowed
activeTab: string | null          // an `id` of `tabs`, or null when none open
lastSavedAt: string | null        // ISO 8601 UTC of the last successful save of any note this session; null before the first
```
`id`: opaque, unique among open tabs (A). `path`: library-relative with `/`, `null` while the note has never been saved (A). `title`: the note's title (T2 `titleOf`), "Untitled" for an empty new note. `dirty`: from the first change until the save has landed. The T1 and T3 fields stay as they are (`syncState` is `"no-host"` with only Local libraries).

## Reference harness (`pnpm ref`)
`reference/SPECS-T5.md`. The design side passes today; the app side needs the ids above and the layout sizes (tab 26-36 px, toolbar 36-44 px, page 600-720 px centred, status bar 22-32 px). The Coder updates `reference/HOOK.md`, never `t5-*`, `fixture.ts`, `targets.ts` or the specs.

## Not covered (left to T4, T6, T8, T9, T10, T12, T16 or the Coder)
Link autocomplete, backlinks, aliases and link updates on rename (T6); the Jolt conflict window and baseRev retries (T8); Insert clip/Frag (T9); Distill and AI buttons' behaviour (T10); ink (T12); audio (T16); slash menu (ISSUES 4); a real split; restoring tabs after a restart; phone layout; undo/redo details; IME; pasted rich text; very large notes.

## Round 2 (review r1, Planner-approved additions; Lydia)
Tests: `e2e/t5-round2.spec.ts`, `e2e-electron/t5-round2.spec.ts`, `test/t5-ipc-rename.test.ts`. The fake bridge gained `failWrites(on)` (every create/write rejects `io: disk full`) and `failCreate(part)` (a create whose path contains `part` rejects). Choices not in the review are **(A)**.
1. **Quit/close flush.** Closing the window or quitting the app never loses text: before the window goes, every tab's `autosave.flush()` has run and landed (the main process holds the close until the renderer says it has flushed; a bounded wait, a few seconds, so a hung renderer cannot block quit). Text typed <400 ms before the close is on disk.
2. **Closing a tab never discards unsaved text.** The tab's close runs `flush`. If the tab is still dirty afterwards (the save failed, the note was never saved and its first `create` failed, or the tab is in "Changed on disk" conflict), the tab **stays open and dirty (A)**, the text stays in the editor, and a notice `data-testid="editor-notice"` (role status) says it was not saved, text matching /not saved|could not save|couldn't save/i; a conflict keeps its `changed-on-disk` banner, and nothing is written over their file. No confirm dialog (A). After the cause is gone (disk works, `Keep mine` or `Load theirs`), closing the tab closes it, with the text saved. A clean tab, or one whose save works, closes at once with no notice.
3. **CRLF.** A note whose body is CRLF keeps CRLF on every line, front matter included, after an edit: the only bytes that change are the edit and `updated`. A new line typed in it is CRLF. Opening, Source toggle and an edit that returns to the saved text write nothing.
4. **Concurrent pastes.** Two pastes in the same minute dispatched in the same task get distinct names (`paste-….png`, `paste-…-2.png`, any order), both files land, both embeds are in the note, no notice.
5. **Pasted image extension** follows the clipboard file's type: `image/png` `.png`, `image/jpeg` `.jpg` (A), `image/webp` `.webp`, `image/gif` `.gif`; bytes unchanged; the embed names that file; the image renders.
6. **IPC `rename`** (`distill:store:rename`) rejects a `newName` not ending in `.md` (case-insensitive) with `bad-path: <path>`; nothing moves. `create`/`write` extension rules are not tested.
7. **Partial multi-file drop.** If a file of a drop fails to land, the files that did land each keep an embed in the note (the bridge has no delete, so no orphan files), no embed names the failed file, and an `editor-notice` says so (A).
