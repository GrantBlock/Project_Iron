<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T4 contract: what the tests need (Lydia, Team A)

Written before the code, for the Coder. The ticket (`../../tickets/T4.md`) is the source; where it is silent the choice is marked **(A)**, the smallest that fits. If an (A) looks wrong, put a row in `ISSUES.md`; do not edit the tests. Paths are relative to `products/distill/app/`. Invented names only. Grant's 2026-12-13 decisions apply (common design: mark and name in the top row of the left sidebar, no full-width header).

## Tests
| File | Runs | Covers |
| --- | --- | --- |
| `e2e/t4-sidebar.spec.ts` | `pnpm e2e` | the sidebar on the T4 fake bridge: layout, tree, badges, lazy load, sort, collapse memory, New note / Ctrl+N, rename, delete, trash, move, Share / Make local (confirm, cancel), links and `.assets/` after each, Recent, Pinned, offline / unauthorized / no host, unsupported names, Jolt-link warning, `state().sidebar` |
| `e2e-electron/t4-sidebar.spec.ts` | `xvfb-run -a pnpm e2e:electron` | the same flows on a real temp Local library and a Shared library on the fake Netting server: bytes and `.assets/` on disk and on the host, offline when the server stops, "sign in again", no-host fallback, numbered trash, persistence across a restart |
| `test/t4-store.test.ts` | `pnpm test` | store nits from review r2 (Local and Shared on the fake server): unsupported names listed, `status()` `unauthorized`, same note deleted twice in a day |
| `test/t4-sidebar-model.test.ts` | `pnpm test` | pure helpers: `src/sidebar/model.ts`, `src/sidebar/joltLinks.ts` |
| `reference/specs/t4-sidebar.spec.ts` | `pnpm ref` | layout of the left sidebar on `LeftNav.dc.html` first, then on the app (`reference/SPECS-T4.md`) |
| changed T1 tests | `pnpm e2e`, `pnpm ref` | see "Changed T1 tests" |
| helpers, not tests | | `test/t4-fake-bridge.ts` (in-memory multi-library bridge + `fake4(page)`), `test/t4-fixtures.ts`, `reference/t4-fixture.ts`, `reference/t4-design-shim.ts` |

No new dependency. The tests use the DOM, roles and the ids below.

## Changed T1 tests (Grant-approved 2026-12-13, ISSUES 13)
`e2e/t1-shell.spec.ts`: (1) "the header shows the mark, the name Distill, an empty tab strip, + , Search and the sync pill" is replaced by "the top row of the left sidebar shows the mark and the name Distill; the tab strip, + and the sync pill head the viewing area; Search is in the left sidebar"; (2) in "the web entry … same frame" the sync pill is looked up in `[data-col="view"]` instead of inside `app-header`. `reference/specs/t1-frame.spec.ts`: "the header shows the Distill mark and the name Distill" gains the position checks. Docs `test/CONTRACT-TESTS.md` and `reference/SPECS.md` updated (`app-header` row). All other T1 assertions are kept; `app-header` is the top row of the left sidebar (inside `col-left`, `x,y <= 1`, at most 281 px wide, 32–64 px high: mark, "Distill", `collapse-left`), `tablist` / `New tab` / `sync-pill` head the viewing area, right of the sidebar (`x >= 279`; the strip is `y <= 1`, the pill `y <= 44`; not necessarily inside `col-view`), `Search` is a button of the left sidebar. These go red until T4 builds.

## The bridge (additions to the T5 bridge; `src/platform/` + `electron/preload.cjs` + `src/native/ipc.ts`)
All members take a library id first, paths are library-relative with `/`, a rejection is an `Error` whose message starts with the store code and `": "`. They run over the T3 store (`createLocalStore` / `createSharedStore`); the fake bridge in `test/t4-fake-bridge.ts` is the reference for the shapes.
```ts
window.distill.libraries(): Promise<LibraryView[]>   // status now also "unauthorized"; `notes` as in T5 (flat .md paths, no .assets, no hidden); unreachable => notes []
window.distill.store = { …T5,
  list(library, folder): Promise<{ name; path; kind: "file"|"dir"; rev?; unsupported?: true }[]>   // unsupported: the name normPath refuses (":" or trailing dot/space); listed, never hidden
  mkdir(library, path): Promise<void>
  move(library, path, to): Promise<{ path }>                       // a note and its `<note>.assets/`; `exists` leaves both places untouched
  delete(library, path): Promise<{ trashPath }>                    // to `.distill/trash/<YYYY-MM-DD>/…`; a second delete of the same path the same day is numbered, never `exists`
  restore(library, trashPath): Promise<{ path }>                   // the ORIGINAL path ("exists" if taken, nothing lost)
  listTrash(library): Promise<{ trashPath; originalPath; deletedAt }[]>
  purge(library, trashPath): Promise<void>                         // Local; Shared may reject `invalid` (T3 ISSUES 22)
  transfer(fromLibrary, path, toLibrary, toPath): Promise<{ path }> // Share / Make local: the note and its `.assets/` land in the other library, then leave the first; `exists` at the target changes nothing
}
```
Store changes (Vitest, `test/t4-store.test.ts`): `Entry.unsupported`; `Store.status()` returns `"unauthorized"` on a 401 (A: also for a missing token) and still `"online"` / `"offline"` / `"no-host"` / `"local"`; deleting a path whose trash copy exists the same day numbers the copy (A: ` 2`, ` 3`, `.assets/` follows it; `trashPath` keeps the prefix `.distill/trash/<date>/`; `listTrash` reports `originalPath` of the live name, so each restores to it). The fake Netting server's `DELETE` numbers the same way (the Coder updates `test/fake-netting/index.ts`). **Sidebar persistence** needs no bridge member: `localStorage` of the page (as T1's `distill.theme`), key names free; it survives a reload and a restart of the app.

Shared in Electron (A): the main process takes the Netting host from the environment, only when not packaged and `DISTILL_E2E=1`: `DISTILL_NETTING_URL` (the fake server's `url`, `http://127.0.0.1:<port>/v1`) and `DISTILL_NETTING_TOKEN` (its `token`). Without them every Shared library is `no-host`. `libraries.json` entries `{ scope: "shared", root: "Shared/Plant" }` (host path). Shared status is probed again at least every 5 s (A) so an offline host shows within 10 s; the browser fake changes status the same way.

Statuses on a Shared library (`LibraryView.status`): `online` | `offline` | `no-host` | `unauthorized`. `reachable` is true only for `online`.

## Sidebar: structure and ids
Top to bottom in `[data-col="left"]`: `app-header` (T1) · `new-note` (button named `New note`; disabled only when no library can take a note) · `quick-open` (button named `Quick open`, text contains `Ctrl K`) · button named `Search` · `sidebar-recent` (heading `Recent`) · `sidebar-pinned` (heading `Pinned`) · `library-list` with headings `LOCAL` then `SHARED` · heading `Tags` · `Appearance`. `empty-local` / `empty-shared` stay (no library of that scope); `empty-recent` / `empty-pinned` are the empty lines of the two sections.

| Where | Contract |
| --- | --- |
| `tags-heading` | the `Tags` heading (T1 role heading kept) |
| `group-toggle-local`, `group-toggle-shared` | the button in the `LOCAL` / `SHARED` heading that collapses and expands the group (`aria-expanded`) |
| `library-<id>` | one per library inside its group (T3 id kept); its first child is `library-header` (button: arrow, name, `scope-badge`; `data-scope="local"\|"shared"`, `aria-expanded`) |
| `library-<id>-status` | T3 id kept: Shared and not online only. Text: `No Netting host`, `Netting host offline` (contains "offline"), `Sign in again` (unauthorized; matches /sign in again/i) |
| `tree-item` | one row per note and folder under an expanded library or folder: `data-library`, `data-path` (library-relative), `data-kind="note"\|"folder"`, `aria-expanded` (folders), `aria-selected`, `draggable`, focusable; contains the label button `note-row` (notes; text is exactly the file name without `.md`; T3/T5 id kept) or `folder-row` (text is exactly the folder name), a `scope-badge` (text exactly `Local` or `Shared`, the library's scope) and, for Shared items of a library that is not online, `offline-flag` (text `offline`) and `data-offline="true"` on the item |
| tree rules (A) | only `.md` notes and folders are listed; `<note>.assets` folders and other files are not. Folders first, then notes, each case-insensitive by name. Lazy: a folder is listed (`store.list`) when first expanded; at a device's first view the library's top-level folders start expanded (A: so the T3 e2e keeps seeing notes), deeper ones collapsed. A group, a library or a folder collapses and expands by its row; the state is remembered per device |
| unsupported (A) | an entry with `unsupported` is shown as a `tree-item` with `data-unsupported="true"` and an `unsupported-flag` (text `unsupported`), no `note-row` / `folder-row` button; it cannot be opened, renamed or dragged; clicking it shows `sidebar-notice` naming the problem, no tab opens, nothing is thrown |
| `sidebar-notice` | `role="status"`, one line at the top of the sidebar's list; text for: Ctrl+N falling back (matches /no netting host/i and names the Local library), a refused action (`exists`), Reveal in Jolt (matches /jolt/i), Quick open stub (matches /quick open/i), unsupported item |
| `sidebar-recent` / `recent-item` | last 20 notes opened (click, link, or a new note once saved), newest first, no duplicates, per device; row text is the note's title-file name; click opens |
| `sidebar-pinned` / `pinned-item` | pinned notes and folders, in pin order, per device; click opens a note / reveals and selects a folder |
| context menu | right click on a `tree-item`: `role="menu"` named `Actions`; `menuitem`s by exact name. Note: `New note`, `Rename`, `Delete`, `Pin` or `Unpin`, `Share` (in a Local library) or `Make local` (in a Shared one), `Reveal in Jolt`. Folder: `New note`, `New folder`, `Pin` or `Unpin`. Library header: `New note`, `New folder`. Escape closes it. Rename / Delete / Move apply to notes only (A: the T3 store has no folder move or delete) |
| keys | on a focused note `tree-item`: `F2` rename, `Delete` to trash, `Enter` opens. `Ctrl+N` anywhere (T5), `Ctrl+K` Quick open (stub), `Ctrl+Shift+F` Search (T7, nothing yet) |
| `inline-input` | the textbox that replaces a row's label for Rename (text selected, file name without `.md`) and for New folder; Enter commits, Escape cancels, blur cancels (A) |
| `confirm-dialog` | `role="dialog"`; Share: name matches /share/i, buttons `Share` and `Cancel`; Make local: /make local/i, `Make local` and `Cancel`; permanent delete: /delete/i, `Delete forever` and `Cancel`. The text names both places (source and target library, and the target folder when it is not the root) |
| Trash | the footer button `Trash` opens `role="dialog"` named `Trash` with `trash-item` rows (`data-library`, `data-trash-path`; text contains the original file name and the library name) each with `Restore` and `Delete forever` (the second opens `confirm-dialog`; Shared rows may omit it) |
| `jolt-warning` | see below |

## Behaviour
1. **New note** (button, `Ctrl+N`, menu): the editor takes focus in one action (T5). The note is created by T5's first save, named from its title, in: the selected folder if one is selected (its library and scope win, A); else the default library root. Default = first reachable Shared library, else the first Local library with `sidebar-notice` (/no netting host/i, one line, A). No notice when a Shared library took it. `state().sidebar.selected` names the folder.
2. **Rename** (F2 / menu): `store.rename` with the typed name plus `.md`; `.assets/` goes along; an open tab's `path` follows with no `changed-on-disk` banner; a taken name keeps the old one and shows `sidebar-notice` (/exists|already/i). Links are not rewritten here (T6).
3. **Delete** (Delete / menu): `store.delete`; the row leaves the tree, the open tab of that note closes without writing (A); `.assets/` goes with it. **Trash** lists it; `Restore` puts note and `.assets/` back at the original path (a taken path shows a notice, nothing lost). `Delete forever` asks, then `purge`; Cancel changes nothing.
4. **Drag** a note onto a folder or library header of the same library: `store.move` into it (no confirm); target name taken => notice, nothing moves. Drag onto a folder or library header of the other scope: `confirm-dialog` (Share / Make local) naming both places; Cancel changes nothing on disk or in the tree; the confirmed action calls `store.transfer` and the tree and `state()` follow. Menu `Share` / `Make local` open the same dialog for the first reachable library of the other scope, root (A).
5. **Links** (A, extends T5 ISSUES 28): a `[[name]]` link opens its target by file name in the note's own library, then in the other reachable libraries. So after move, share, make local and restore, clicking a link to the note from another note opens it (tab `path` = its new path).
6. **Recent / Pinned / expanded / selected** persist per device (reload, restart). `Pin` on a folder or note adds a `pinned-item`.
7. **Offline** (A): the sidebar keeps the Shared items it has already listed, greyed with `offline-flag`; nothing new can be listed until the host is back (then the flags go).
8. **Jolt links** (O4, A): a Jolt link is a Markdown link whose target is `jolt://local/<path>` (a Local Jolt file) or `jolt://shared/<path>`. `src/sidebar/joltLinks.ts` exports `findJoltLinks(text): { target: string; scope: "local"|"shared"; label: string; from: number; to: number }[]` and `newLocalJoltLinks(before: string, after: string): JoltLink[]` (the Local links in `after` that `before` did not have, by target). In a **Shared** note, when an edit adds a Local Jolt link, `jolt-warning` (`role="alert"`, text matches /only on this (pc|device)|other (pcs|devices)/i, a `Got it` button that closes it) shows once for that target in that note's session; editing on, reopening the note or typing the link again does not show it again. A Local note, or a `jolt://shared/` link, never warns. Every Local Jolt link in a Shared note carries `data-testid="jolt-link-marker"` in the editor (also after reopening).
9. **`__distill.state().sidebar`** = `{ selected: string | null, expanded: string[], recent: string[], pinned: string[] }`. Keys are `<libraryId>:<path>` (":" cannot be in a file name, so it is unambiguous); a library root is `<libraryId>:`; groups are `group:local` and `group:shared`. `expanded` lists what is open (groups and libraries start open). `recent`: newest first, at most 20. `pinned`: pin order. `selected`: the last item clicked or created in the sidebar, or null.

## Not covered
Phone layout (T13), search and tags contents (T7, T6), real Jolt calls and the Jolt picker (T9), offline queue and cache (T8), folder rename/delete/move (A), keyboard drag, multi-select, undo of a move, the marker's look (only its presence).

## Round 2 (review r1, Lydia, Planner-approved)
Tests for Farengar's must-fix 1 and should-fix 2-6 (`../reviews/T4-review-r1.md`), written before the code. No existing assertion changed. Planner's (A) choices until Grant answers the review's two questions: **(a)** after Share / Make local the Local source goes to the **Local trash** (restorable), not purged; **(b)** a note whose `.assets/` holds a symlink or goes deeper than the 32-level cap is **refused**.

| File | Runs | Covers |
| --- | --- | --- |
| `test/t4-transfer-r2.test.ts` | `pnpm test` | `transferNote` rules 1-4 (real Local store, fake Netting) |
| `test/t4-ipc-move.test.ts` | `pnpm test` | rule 6 |
| `e2e/t4-round2.spec.ts` | `pnpm e2e` | rules 1 (editor side), 3, 5 on the T4 fake bridge |
| `e2e-electron/t4-round2.spec.ts` | `xvfb-run -a pnpm e2e:electron` | rules 2 (notice text), 4 on real disk and the fake host |
| helper `test/t4-fake-bridge.ts` | | adds `holdTransfers()` / `releaseTransfer()` (a slow host); a released transfer rejects `invalid: the note changed while it was being copied` if the source note's revision moved meanwhile |

1. **Source changed during a transfer.** Before the source leaves, `transferNote` reads it again (the note and every `.assets/` file) and compares with what it copied. If anything differs it **rolls the target back** (A: not "keep both": a second, older copy would only confuse) and rejects `StoreError("invalid")` whose message contains "changed". The source is untouched (newer text, all files, not in the trash, not set aside); the target holds nothing live and nothing in its trash list. No retry inside; the user Shares again. The sidebar shows the notice (contains "changed"), does not retarget, and the open tab keeps its path and the newer text (it is not reloaded from the target). Applies to Local and Shared sources.
2. **Host down or failing mid-transfer.** The source is untouched. A rolled-back target file leaves no live path and no row in `listTrash()` (Shared has no purge: roll back by moving under a hidden folder such as `.distill/transferred/`, not by `delete`). If the rollback cannot reach the host, a retry later must still succeed: a target `.assets/` with **no note** whose files match the source byte for byte is carried on over (A). Other bytes there are never overwritten: `exists`, and the message names the assets folder (`Pump.assets`, shown in the notice as that folder, not as "“Pump.md” already exists").
3. **Title-driven rename, two tabs of one note.** `answerRename` retargets every tab of the note (like the sidebar's own rename), with no write to the old path; later saves from any of them go to the new file and end clean. Recent, Pinned and `selected` are rekeyed (`state().sidebar`).
4. **Share leaves the Local source in the Local trash, after a read-back.** New option `source: "trash"` for `transferNote` (the IPC uses it for a Local source): the note and `.assets/` go to `.distill/trash/…` like a delete and `restore` brings them back to the original path. `"purge"` keeps its meaning (Hrongar's unit test stays valid). Before the source leaves, the target's note and every attachment are read back and compared with the source; a mismatch rolls the target back and rejects `invalid` (source untouched, not in the trash). A symlink (file or folder) in `.assets/`, or folders deeper than 32 levels, reject `bad-path` before anything is copied; the notice reads "Not moved" and names the attachments (`.assets`). Make local keeps its Shared set-aside.
5. **Delete flushes first.** `deleteNote` flushes the open tab (like move, rename, transfer) before `store.delete`; text typed under 400 ms earlier is in the trashed copy and comes back on Restore. A tab that cannot be saved stops the delete with a notice (A).
6. **IPC `distill:store:move`** refuses a target not ending `.md` with `bad-path: <target>`, nothing moved, as `rename` does.

**Planner-approved test change (ISSUES 43, follows Planner (A) Local-trash-after-Share; Grant to confirm):** `e2e-electron/t4-sidebar.spec.ts` "[T4-1] share, make local, delete and restore …" now expects, after the Delete step, exactly `.distill/trash/<day>/Archive/Pump skid notes.md` and `.distill/trash/<day>/Projects/Pump skid notes.md` (with its `.assets/pic.png`) instead of `toHaveLength(1)`; its Restore picks the Archive row by `data-trash-path` (two rows share the name); and after the restore the trash is exactly the Projects copy instead of `[]`. Every other assertion is unchanged. `src/store/transfer.test.ts` stays valid (it uses `"purge"`).
