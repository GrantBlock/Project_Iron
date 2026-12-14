<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T6 contract: what the tests need (Lydia, Team A)

Written before the code, for the Coder. The ticket (`../../tickets/T6.md`) is the source; where it is silent the choice is marked **(A)**, the smallest that fits Obsidian. If an (A) looks wrong, put a row in `ISSUES.md`; do not edit the tests. Paths are relative to `products/distill/app/`. Invented names only. Grant's 2026-12-13 decisions apply: no backwards compatibility (nothing here keeps an old format working); the YAML repair rule is Draft, so **no test requires it**; the raw YAML view only refuses text that is not YAML.

## Tests
| File | Runs | Covers |
| --- | --- | --- |
| `test/t6-resolve.test.ts` | `pnpm test` | resolution on the invented vault: name, case, alias, name beats alias, duplicate names (own folder, nearest folder, path order), folder parts and `/Name`, heading and block links, unresolved, Markdown links, across libraries |
| `test/t6-index.test.ts` | `pnpm test` | what the index holds (notes, aliases, headings, links with line and line text, tags), counts, backlinks, edges, tag counts from files, tag tree, across libraries, **rebuilt = kept up to date after a scripted series of 16 edits** |
| `test/t6-rename.test.ts` | `pnpm test` | `planRename`: exact texts for a rename, a move, a name that exists elsewhere, case-only; a property over 50 renames and moves of a web of notes |
| `test/t6-suggest.test.ts` | `pnpm test` | `completeLink`: names, aliases, titles, duplicates, headings after `#`, nothing after `\|` |
| `e2e/t6-links.spec.ts` | `pnpm e2e` | links in the editor (alias, heading, block, duplicates, unresolved, create on click, live), `[[` autocomplete, rename / move / title rename / Undo / Share / Shared rename on the T4 fake bridge |
| `e2e/t6-panel.spec.ts` | `pnpm e2e` | right sidebar: sections and collapse state, Outline, Backlinks, the note's tags, Properties (form, edit, raw YAML) |
| `e2e/t6-index.spec.ts` | `pnpm e2e` | left sidebar Tags tree and filter, `state().index`, scripted edits then a second page built from the final files |
| `e2e-electron/t6-links.spec.ts` | `xvfb-run -a pnpm e2e:electron` | rename on real folders (bytes, CRLF, BOM, other library's hash, no temp file, Undo), index and tags after scripted edits and a **restart**, Properties on disk |
| `reference/specs/t6-right-panel.spec.ts` | `pnpm ref` | layout of the right panel on `RightPanel.dc.html` first, then on the app (`reference/SPECS-T6.md`) |
| helpers, not tests | | `test/t6-fixtures.ts` (invented notes, numbers computed from files), `test/t6-ui.ts`, `reference/t6-fixture.ts`, `reference/t6-design-shim.ts` |

No new dependency. The unit tests are Vitest in the Node environment (`// @vitest-environment node`); the e2e tests use the DOM, roles and the ids below.

## Modules (Vitest imports them by these paths and names)
All pure: no disk, no Electron, no network. A "file" is the whole text of a note (front matter included) as a `string`, or its bytes (`Uint8Array`, UTF-8, BOM allowed, CRLF allowed). Paths are library-relative with `/`. Lines are 1-based in the whole file (front matter counted, BOM not), as T2's `parseLinks` / `parseHeadings`.

### `src/index/links.ts`
```ts
export interface LinkRef { target: string; heading?: string | null; block?: string | null; type?: "wiki" | "markdown" }   // target as T2 `Link.target` (Markdown targets percent-decoded)
export interface IndexedLink { line: number; lineText: string; type: "wiki" | "markdown"; embed: boolean; raw: string; target: string; heading: string | null; block: string | null; label: string | null }
export interface IndexedNote { path: string; id: string | null; title: string; aliases: string[]; tags: string[]; headings: Heading[]; links: IndexedLink[] }   // Heading = T2's
export type Resolution =
  | { status: "resolved"; path: string; via: "name" | "alias" | "path"; anchor: "none" | "found" | "missing"; line: number | null }
  | { status: "unresolved" }
export interface Backlink { from: string; line: number; lineText: string }
export interface LinkIndex {
  update(path: string, source: string | Uint8Array | null): void   // add or replace a note; null removes it (an unknown path: nothing happens)
  move(from: string, to: string): void                              // = remove `from`, add `to` with the same content
  notes(): IndexedNote[]                                            // sorted by path, UTF-16 code-unit order
  note(path: string): IndexedNote | undefined
  resolve(from: string, link: LinkRef): Resolution                  // `from` = the path of the linking note
  backlinks(path: string): Backlink[]                               // one item per linking LINE, sorted by `from` then `line`; a note's links to itself are left out
  tagCounts(): Record<string, number>                               // lower-case tag -> number of notes with that tag exactly as written
  counts(): { notes: number; links: number; unresolved: number; tags: Record<string, number> }   // this library only
  edges(): { from: string; to: string | null; line: number }[]     // every note link once, by note path then file order; the node map (T11) reads this
  snapshot(): unknown                                               // plain JSON; equal for an index built from the files and one kept up to date
}
export function createLinkIndex(notes?: Record<string, string | Uint8Array>): LinkIndex
export interface LibraryIndex { id: string; index: LinkIndex }
export function resolveAcross(libs: LibraryIndex[], from: { library: string; path: string }, link: LinkRef): (Resolution & { library?: string })
export function countsAcross(libs: LibraryIndex[]): { notes: number; links: number; unresolved: number; tags: Record<string, number> }
export function backlinksAcross(libs: LibraryIndex[], target: { library: string; path: string }): { library: string; from: string; line: number; lineText: string }[]
```
**Indexed note.** `title` = T2 `titleOf(note, fileName)`. `aliases` = front matter `aliases`. `tags` = T2 `collectTags` (front matter and inline, one per note, case-insensitive), lower-cased, in that order. `links` = T2 `parseLinks` without **attachment links**: a target whose extension (after the last `.`, 1 to 5 letters or digits with at least one letter) is not `md` (`![[pic.png]]`, `[[song.m4a]]`, `[d](sheet.xlsx)`); `[[Rev 1.2]]` is a note (A). Code, web links and `jolt://` links are not links (T2). `lineText` = the line as written, no line end.

**Resolution (A, the ticket's order, then Obsidian):**
1. An empty `target` (`[[#Heading]]`) is the linking note. A target is trimmed and a trailing `.md` dropped (case-insensitive).
2. Leading `/`: the exact path from the library root, case-insensitive (`via "path"`).
3. A **Markdown link** (`type: "markdown"`) first tries the path relative to the linking note's folder (`./`, `../`), then the path from the root; a target with `..` or `.` segments goes no further; otherwise it falls back as a wiki link (`[x](Line 3 guides.md)` works as Obsidian's does).
4. A target with `/`: the notes whose path (without `.md`) equals it or ends with `/` + it, case-insensitive (`via "path"`).
5. Else the notes whose **file name** equals it, case-insensitive (`via "name"`); if none, the notes whose **alias** equals it, trimmed, case-insensitive (`via "alias"`). A file name always beats an alias.
6. Several candidates: the one **in the linking note's folder**; else the longest common leading folder path with the linking note; else the **fewest folders**; else the path that sorts first. Always the same answer.
7. `heading`: looked up in the resolved note only: case-insensitive, runs of spaces collapsed, closing `##` not part of the text, any level. `block`: the line that ends with `^id`. Found: `anchor "found"`, `line` = its line. Not found: the note still resolves, `anchor "missing"`, `line null`. No heading or block asked: `anchor "none"`.
8. No match anywhere: `{ status: "unresolved" }`. A name that only starts like another is not a match.

**Across libraries (ISSUES 37, 41; T4 contract "Links").** `resolveAcross` asks the note's own library first, then the other libraries in the order of the array; `library` names the one that answered. A library that is not in the array is not asked (the app leaves out an unreachable Shared library). `countsAcross`: `unresolved` = links that resolve nowhere; `tags` = the libraries' tag counts added. `backlinksAcross`: every link of every library that `resolveAcross` sends to `target`, one item per line.

### `src/index/rename.ts`
```ts
export interface RenameEdit { path: string; before: string; after: string; changes: number }   // path = the note's path AFTER the move
export interface RenamePlan { from: string; to: string; edits: RenameEdit[] }                    // sorted by path; only notes whose text changes
export function planRename(files: Record<string, string>, from: string, to: string): RenamePlan   // `files`: every note of ONE library by its current path, `from` among them
```
`to` may differ from `from` in the file name, the folder, or both. The rewrite is **minimal and byte exact**:
- Only link text changes; with every link span blanked (`maskLinks` in `test/t6-fixtures.ts`) `before` and `after` are equal. Front matter, code, CRLF, a BOM, and links that need no change stay byte for byte. The edits do not stamp `updated` (they are not an edit by the user, A).
- A link is rewritten only if it **meant the moved note** (it resolved to it before) or it is **in the moved note itself**, and its old text no longer resolves to the same note from its place after the move. Alias links, case-only renames, bare names that are still unique are therefore left alone. Links to other notes in other notes are never touched, even when a new namesake changes which note a bare name reaches (known limit (A), ISSUES 47).
- Wiki link: only the target part changes; `|label`, `#heading`, `#^block`, `!` and a written `.md` stay. New text: the **shortest unique form** of the new path, never fewer folder parts than the old text had (`[[Projects/Pump]]` stays qualified); if the stem is not unique the shortest folder suffix that is (`Archive/Meeting`); a note at the root with namesakes is `/Name`.
- Markdown link: the path relative to the linking note's (new) folder, spaces as `%20`, `#fragment` and a `<...>` form kept (inside `<...>` spaces stay).
- A note's own links to itself follow it. `changes` counts the links rewritten in that note.
- `from === to` and a case-only rename: `edits` is `[]`. Attachment links (`![[Old.assets/pic.png]]`, any extension but `md`) are **not rewritten** (open question, ISSUES 47).

### `src/index/suggest.ts`
```ts
export interface Suggestion { kind: "note" | "title" | "alias" | "heading"; label: string; detail: string; insert: string; path: string }
export function completeLink(index: LinkIndex, typed: string, from: string): Suggestion[]   // `typed` = the text after `[[` up to the cursor
```
`insert` is what goes between `[[` and `]]`. No `|` in `typed`, else `[]`. With `#`: the headings (all levels, file order) of the note named before it (resolved like a link, `from` for an empty one), filtered by the text after it (substring, case-insensitive); `insert` = the note part **as typed** + `#` + heading. Without `#`: one `note` entry per note (`label` = file name, `insert` = its shortest unique form as in `planRename`, `detail` contains its folder), plus, for a non-empty query, a `title` entry when the title is not the file name and an `alias` entry per alias that is not the file name or the title; `insert` = `<unique form>|<title or alias>`, `detail` contains the file name. Match = substring, case-insensitive on `label`; labels that start with the query before labels that only contain it, then note, title, alias, then label, then path. An empty query lists notes only.

### `src/index/tags.ts`
```ts
export interface TagNode { tag: string; name: string; count: number; own: number; children: TagNode[] }
export function buildTagTree(noteTags: string[][]): TagNode[]   // one array of lower-case tags per note
```
`count` = notes that carry the tag or any tag below it, each once; `own` = notes with exactly the tag; children and roots sorted by `name` (code-unit order).

## The app's index (`src/index/` wiring, A)
- **Per library, cache only, rebuilt from the files at any time.** It enumerates notes from `libraries()` (`LibraryView.notes`, flat) and reads them with `store.read`; it never calls `store.list` (the T4 lazy-load test counts `list` calls). It reads Local and reachable Shared libraries; an unreachable Shared library keeps the index it had or none. It makes **no write** at all.
- Kept current from the T3 watcher events, from the app's own saves and renames, and by the `libraries()` poll (T4: 4 s). An edit shows within 3 s in the sidebar, the editor's link marks and `state().index`; the tests allow 5 s.
- It must be ready for the first rename: the plan reads whatever notes it needs, never trusts an index that has not finished.
- **`state().index`** `= countsAcross(<reachable libraries in list order>)`, exactly the keys `notes`, `links`, `unresolved`, `tags`; `tags` keys are lower case, values are note counts; a fresh plain object on every call; `{ notes: 0, links: 0, unresolved: 0, tags: {} }` before anything is indexed. `reference/HOOK.md` gets the row.

## Editor
- Every rendered link keeps T5's `data-wikilink` on its label span. An **unresolved** link (nowhere in any reachable library) also has `data-unresolved="true"` and looks different (colour, underline style, style or opacity; the tests compare computed styles). A link to a missing heading or block is resolved.
- Click on a link: resolves with `resolveAcross`; opens **a new tab** (ISSUES 41) at the note; with a heading or block, the caret is on that line (focus in the editor) and the line is in view. **Unresolved: creates `<folder of the linking note>/<Target>.md`** with T2 `stampForSave` front matter (`id`, `created`, `updated`) and the body `# <Target>`, in the linking note's library, and opens it (A). `[[Folder/Missing]]` and file-unsafe names are not tested.
- **`[[` autocomplete**: CodeMirror's list: `role="listbox"` with `role="option"` entries, shown while the cursor is after an unclosed `[[`. An option's text contains the suggestion's `label` and `detail`. Enter or a click inserts `insert` and the closing `]]`, replaces what was typed, never doubles brackets (`]]]` or `[[[` anywhere fails the tests), puts the cursor after `]]`; Escape closes it and inserts nothing; after `|` no list. Own library's notes only (A).

## Rename and move (browser and Electron)
- **When:** the sidebar's Rename (F2, menu), a drag onto a folder or library header of the same library (T4 `move`), and the title-driven "Rename file" (T5 `answerRename`). Share / Make local (`transfer`) leave the library and **rewrite nothing** (T4's fallback finds the note in its new library); a refused rename (`exists`) writes nothing.
- **One batch:** the file rename, the open tabs' retarget and every link rewrite are one user action. Each rewritten note is written **once**, through `store.write` with the rev just read (a plan that finds a note changed meanwhile stops with a notice and rewrites nothing further, A); a linking note open in a tab takes the new text without a banner; unsaved typing in it is flushed first and kept; the tab's own save never stamps over the batch. The renamed note's own links to itself are rewritten in the same batch.
- **Notice and Undo:** `sidebar-notice` reads "Updated 13 links in 5 notes" (the numbers of `planRename`: links rewritten, notes whose text changed, the renamed note counted when it changed) and holds a button `data-testid="links-undo"` named `Undo`. It stays at least 10 s or until the next sidebar action (A). **Undo** undoes the whole batch: the note goes back to its path, every rewritten note to its previous bytes, the tabs follow. If any rewritten note changed since (its rev moved) Undo changes nothing and the notice says so (contains "changed") (A, all or nothing).
- **Only the note's own library.** Links in other libraries are never rewritten. The reconciliation with T4's cross-library fallback: a link in library B that reached a note of library A only through the fallback is **not** touched when A's note is renamed; after the rename it falls through the libraries in list order again (it may reach a namesake in a third library, as the test with "Shop notes" shows) or becomes unresolved (styled so, counted in `state().index.unresolved`). Same for a Shared library: renaming there updates Shared notes only. This is Planner-visible (ISSUES 47): the alternative, rewriting across libraries, would write into Shared notes from a Local rename.
- Front matter links (`related: "[[Old]]"`) are not rewritten (A).

## Right sidebar (`col-right`)
T1's four `section-header` buttons stay: with **no note open** they read exactly `Outline`, `Backlinks`, `Tags · Properties`, `AI notes`, all `aria-expanded="false"` and no `section-body` is shown (T1 test). With a note open:
| Where | Contract |
| --- | --- |
| `section-header` | `data-section="outline" \| "backlinks" \| "tags-properties" \| "ai-notes"`; `aria-expanded`; click toggles. Inside it a `section-label` span (the text of the label) and, for Backlinks, `backlinks-count` (text = the number, rendered only with a note open; the button's text is then `Backlinks · 11` or `Backlinks 11`) |
| `section-body` | one per expanded section, `data-section` as above; absent or hidden when collapsed. Defaults for a note open: Outline, Backlinks, Tags · Properties expanded, AI notes collapsed (A). The state is kept per device (`localStorage`, survives reload and restart) |
| Outline | `outline-list` holds one `outline-item` (a button) per heading: text = the heading's text (no `#`), `data-level` 1–6, `data-line` (whole-file line). Sub-levels are indented. A click moves the caret to the heading's line, scrolls it into view and focuses the editor. Follows typing within 3 s |
| Backlinks | `backlinks-list` holds one `backlink-item` per **linking line** (`data-library`, `data-path`, `data-line`), with `backlink-title` (the linking note's title) and `backlink-line` (the line as written, trimmed). `backlinks-count` = the number of items. `backlinks-empty` when none. Includes links by alias, heading, block, path, Markdown and note embeds, and links from other libraries that fall back to this note; not code, not the note's own links, not links that resolve to a namesake in the linking note's own library. A click opens the linking note (focus its tab if open, else a new one) with the caret on that line, in view |
| Tags | `note-tags` holds one `note-tag` per tag of the note (`data-tag` lower case, text `#tag`): front matter first, then inline, merged. A click filters like the left sidebar's tag |
| Properties | `properties-form`: `prop-title` (text input, the front matter `title`, empty when none), `prop-tags` and `prop-aliases` (text inputs, comma separated, front matter only; commit on Enter or blur), `prop-ai` (`<select>` `manual` / `enabled`; commits on change), `prop-created` and `prop-updated` (plain text of the front matter value, not editable). Edits go through T2 `updateFrontMatter` then the tab's normal save (`stampForSave`: `updated` changes): **only the edited key's lines and `updated` change; unknown keys, comments, spacing and the body stay byte for byte**. `prop-raw-toggle` swaps the form for `prop-raw` (a textarea holding the front matter text between the fences exactly as in the file, comments included) and back; `prop-raw-apply` writes the typed YAML as the front matter (then the usual `updated`); text that does not parse as YAML shows `prop-raw-error` and writes nothing. No repair of broken front matter is tested or required |
Layout: `reference/SPECS-T6.md` (labels 11 px, bold, spaced capitals, muted; lists 12.5 px; the raw block monospace 11 px with border, radius and its own background). The design's panel is a read-only Info tab; the app's is four collapsible sections (ISSUES 47).

## Left sidebar Tags
Under the `tags-heading` heading (T1/T4 ids kept): `tag-tree`, one `tag-row` per visible tag (`data-tag` lower case full tag, `data-depth` from 0) holding `tag-label` (button, text = the last segment), `tag-count` (the integer) and, for a tag with children, `tag-toggle` (`aria-expanded`; parents start collapsed, A). Rows are in DOM order = visual order, children right under their parent, sorted by name. Counts and tree = `buildTagTree` over **all reachable libraries**. A click on `tag-label` filters: `tag-results` lists a `tag-result` (`data-library`, `data-path`, text = title) for every note carrying the tag or a tag below it; a click on a result opens the note; a second click on the same tag clears the list (A until T7). `empty-tags` when there are none. The footer stays at the bottom (T4).

## Numbers the tests compute from the files (never typed)
Tag counts (`expectedTagCounts`), the tag tree (`expectedTagTree`), note and link totals (`parseLinks` over the fixtures). The one typed number is `unresolved` (2 on the e2e seed: `[[Ghost note]]` and `[[Nowhere]]`; `[[Drive spec]]`, `[[Index]]`, `[[Pump skid notes]]` in the Shared note and `[[Line 3 guides]]` in the shop note are found in another library).

## Existing tests T6 changes (Planner-approved test change, follows T6 ticket Build 4; Grant to confirm; ISSUES 48)
Edited by Lydia: (a) the no-write check counts only writes to the renamed note's old and new paths and also asserts Index.md and Conveyor retrofit.md differ from the seed in link text only; (b) the full round expects `[[Pump skid]]`, not `[[Pump skid notes]]`. Original text of the section follows.
See ISSUES row 48. `e2e/t4-sidebar.spec.ts` "F2 renames in place … no stale write" asserts no `write` op after a rename while Index and Conveyor retrofit link to the note; and "a full round …" expects `Index.md` to still contain `[[Pump skid notes]]` after the note was renamed. Both are T4 facts that T6 supersedes. Every other T4 and T5 test was read against this contract (renames and moves of notes nobody links to, the title-driven rename with two tabs, lazy `list`, `ops()` counts) and is unaffected.

## Round 2 (after Farengar's review `reviews/T6-review-r1.md`; Planner approval given; Planner (A) decisions, Grant to confirm; ISSUES 51, 52)
Tests: `e2e/t6-round2.spec.ts` (browser). The T4 fake bridge got controls for them (`holdReads` in the seed and `releaseReads()`, `setLibrariesDown()`, `librariesCalls()`, `failWrites(from, count)`); no existing behaviour of the bridge changed.
1. **A click never makes a note while the index cannot answer** (must-fix 1). "Cannot answer" = the index is not ready, the link's library is not loaded, or the last `libraries()` call failed (the list is then not trusted, not read as "no libraries"). Then `openLink` creates **nothing** (no `create` op, no file): it waits for the index and resolves again, or shows a notice ("Still reading the libraries, try again"); both pass. When the index is ready again a click on an alias link (`[[CR retrofit]]`) opens `Projects/Conveyor retrofit.md`, never `CR retrofit.md`. **Drawing:** while the index cannot answer, every link of the editor carries `data-pending="true"`, none carries `data-unresolved="true"`, and its computed look (`look()` of `test/t6-ui.ts`) differs from the same link once resolved (A: muted, e.g. lower opacity); `data-pending` is gone when the index answers. A click on a link to nothing is only created after the index is ready and the link is truly unresolved.
2. **Properties form on front matter that does not parse** (must-fix 2). A note whose text has a front matter fence (`frontMatterRange` finds a block) that `parseNote` cannot parse: the form is refused: `prop-title`, `prop-tags`, `prop-aliases`, `prop-ai` are disabled and `prop-refusal` (inside `properties-form`'s panel, `role="alert"`) says "The front matter is not valid YAML. Fix it in Raw YAML first". An edit that still arrives (the test sets a disabled input enabled, types, presses Enter, blurs) writes nothing, adds no second block, stamps nothing, and leaves the tab clean. Looking at Raw YAML (the text between the fences exactly) and leaving writes nothing. **Raw Apply with YAML that parses is the only way out** and then replaces the block (two fences, the body untouched). No repair rule (Grant's Draft).
3. **Undo is all or nothing** (must-fix 3). (a) If the old path is taken (a file made at `from` since the rename), Undo is refused **before any write, rename or move** (zero ops), the notice says why (contains "exist", "taken" or "already"), `links-undo` stays, and after the other file is gone the same Undo puts everything back. (b) If a write fails part-way (the third write throws once), everything already written is written back: every note and the renamed note's path equal what they were before Undo; the notice starts "Not undone" and does not say "Partly"; `links-undo` stays; a second Undo works. (c) If the rollback fails too (every write from the third on throws), the notice says "Partly undone" and never "Nothing was changed" or "Not undone".
4. **Notes that are not valid UTF-8** (should-fix 7): their bytes are never touched (as built); the rename notice counts what was rewritten, as before ("Updated 13 links in 5 notes"), and **names each skipped note in the same `sidebar-notice`** (its file name, and the words "UTF-8", e.g. "Skipped Latin note.md (not UTF-8)"; A).
5. **Raw YAML textarea keeps typed text** (should-fix 10) across a revision change of the open note when the front matter text did not change (the body changed on disk): the textarea stays open with the typed value. (When the front matter text itself changed on disk, asking or a notice is allowed; not tested.)
6. **Left Tags section** (ISSUES 49 #4, Planner (A)): `tags-heading` stays the heading (role heading, name "Tags") and holds a button `tags-toggle` (`aria-expanded`). Collapsed hides `tag-tree`, `empty-tags` and `tag-results`; the heading stays. Open by default (A: the existing tests read the tree without a click). The choice is per device (`localStorage`) and survives a reload. The library tree area (the scrolling ancestor of the library headers) takes the free height (`flex:1; min-height:0`): at a 900 px window at least 300 px, and collapsing Tags gives it back (more than 50 px). The cap `min(12vh, 100px)` goes; it was a stopgap.
7. **Embed cap removed** (ISSUES 49 #3, Planner (A)): the 320 px cap on `.cm-lp-embed-note` goes; no test asserts it. Tests never count link marks by DOM across a long note; they use `__distill.state().index` or scroll the link into view (see "Planner-approved test changes" below).

## Planner-approved test changes of round 2 (Planner (A), Grant to confirm; ISSUES 52)
(a) **Escape** (ISSUES 49 #1): the behaviour "Escape draws the caret's line rendered" is removed. The T6 tests that typed a link and pressed Escape now press `ArrowUp` (the caret leaves the line); assertions unchanged. The Escape that closes the `[[` list is a different test and stays. (b) **Drag tests**: "moving a note to another folder" and "Share does not rewrite" scroll the drop target into view first (robustness only, same assertions). (c) **ISSUES 48 tightening**: the T4 "[T4-1] F2 renames in place" test also asserts that every `write` op goes to `Index.md` or `Projects/Conveyor retrofit.md` of the local library. (d) **Embed cap**: no test relied on it (checked by running the browser suite with the cap removed; see ISSUES 52).

## Not covered
Full-text search and the tag filter's final form (T7); the node map (T11); links in front matter; attachment embeds after a rename (`![[Old.assets/x.png]]`, ISSUES 47); a rename that makes a bare name ambiguous for links to other notes; offline Shared libraries in the index (T8's cache); folder rename or move; phone layout (T13); the AI notes section's content (T10); the Jolt picker's links (T9); `[[^block]]` suggestions.
