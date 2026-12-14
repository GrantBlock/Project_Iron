<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T7 contract: what the tests need (Lydia, Team A)

Written before the code, for the Coder. The ticket (`../../tickets/T7.md`) is the source; where it is silent the choice is marked **(A)**, the smallest that fits. If an (A) looks wrong, put a row in `ISSUES.md`; do not edit the tests. Paths are relative to `products/distill/app/`. Invented names only. Grant's 2026-12-13 decisions apply (no backwards compatibility; Distill never accepts symlinks; common design: mark and name in the top row of the left sidebar).

## Planner-approved test rewrite (ISSUES 58, follows the T7 ticket; Grant to confirm): three old tests rewritten to the T7 behaviour
The Planner approved a rewrite, not a delete. Done by Lydia: (1) `e2e/t4-sidebar.spec.ts` "Quick open (button and Ctrl+K) is a stub until T7 …" is now "Quick open (button and Ctrl+K) opens the palette": the button and Ctrl+K open `quick-palette`, Escape closes it, no stub notice, no ops. (2) `e2e/t6-index.spec.ts` "[T6-4] a click on a tag filters …": a tag click opens `search-panel` with `filter-tag` = `plant`, the same notes as before (computed the same way) as `result-group`s, a click on a result opens it, `filters-reset` clears the tag (the T7 way of clearing it; no second click, the tree is hidden), Escape brings the full tag tree back. (3) "[T6-4] a nested tag filters by itself …": the same two notes via the panel for the note's chip and for the Tags-tree click. Every other assertion is unchanged. They are red until T7 is built. The table below is what they replaced (original reasons):

## Original report: three existing tests that T7 replaces
The brief says a T4 or T6 stub test that T7 replaces is to be reported, not edited. These three assert the stub behaviour itself, so they go red when T7 is built. Each is covered by a T7 test that says the new thing; the Planner decides: delete, or rewrite to the new behaviour.
| # | Test | What it asserts now | Why T7 changes it | Covered in T7 by |
| --- | --- | --- | --- | --- |
| 1 | `e2e/t4-sidebar.spec.ts` "Quick open (button and Ctrl+K) is a stub until T7: a notice says so and nothing else changes" | click on `quick-open` and `Ctrl+K` show `sidebar-notice` matching /quick open/i | Ctrl+K opens the palette; no notice (the stub message goes). Its last line (no ops) still holds | `e2e/t7-quickopen.spec.ts` "the old stub is gone …" |
| 2 | `e2e/t6-index.spec.ts` "[T6-4] a click on a tag filters: a list of the notes that carry it …; a click on a note opens it; a second click on the tag clears it" | `tag-results` / `tag-result` under the Tags tree, cleared by a second click | the ticket says Search replaces T6's tag-click list: a tag click opens the Search panel with the tag filter; the Tags tree is not shown while the panel is open, so there is no second click | `e2e/t7-search.spec.ts` "the tag click of T6 now ends here" (same notes, same click-through) |
| 3 | `e2e/t6-index.spec.ts` "[T6-4] a nested tag filters by itself, and the note's own tag chip does the same" | the right panel's `note-tag` click fills `tag-results` | same | `e2e/t7-search.spec.ts` "a nested tag, and the note's own tag chip in the right panel, do the same" |
`e2e/t6-round2.spec.ts` "[T6 r2-6]" expects `tag-results` hidden when Tags is collapsed: it passes when the element does not exist, so it needs no change. T4-CONTRACT "keys" (Ctrl+K stub, Ctrl+Shift+F "nothing yet") and T6-CONTRACT "Left sidebar Tags" ("until T7") are superseded by this file. A fourth conflict was checked and does not exist: the Search button of T1/T4 stays a button named `Search`; `quick-open` stays a button named `Quick open` containing `Ctrl K`.

## Tests
| File | Runs | Covers |
| --- | --- | --- |
| `test/t7-support.test.ts` | `pnpm test` | **green from the start (test support):** the generator (ticket Build 4), the slow oracle against the hand-checked table |
| `test/t7-search.test.ts` | `pnpm test` | the index: every table query, an 80-query property against the oracle, ranking, lines and highlights, filters, update / move / remove, rebuilt = kept up to date after 16 edits, serialize / load / refuse |
| `test/t7-quickopen.test.ts` | `pnpm test` | Quick open's matching, order, recent, Create note |
| `test/t7-cache.test.ts` | `pnpm test` | the main-process cache channels, the platform member, the web stub |
| `test/t7-timing.test.ts` | `pnpm test` | ticket bullet 1, unit: 5,000 notes, every kind of query under 1 s, results equal the oracle |
| `e2e/t7-quickopen.spec.ts` | `pnpm e2e` | Ctrl+K, rows, alias, fuzzy, path, keys, Ctrl+Enter, Create note (selected folder, default library), no stub |
| `e2e/t7-search.spec.ts` | `pnpm e2e` | the panel: open / close, results, lines, marks, filters (the whole table through the UI), click opens at the match, keyboard, tag click, `state().search` |
| `e2e/t7-live.spec.ts` | `pnpm e2e` | kept current: own saves, other programs, rename, delete, a Shared host that is down, a second device from the final files |
| `e2e/t7-timing.spec.ts` | `pnpm e2e` | ticket bullet 1, browser: keystroke to results shown under 1 s, 5,000 notes, the render cap |
| `e2e-electron/t7-search.spec.ts` | `xvfb-run -a pnpm e2e:electron` | the cache (delete, damage, version, edits while closed), nothing written to a library, watcher, own saves, Create note on disk, the T8 change feed and the T8 cache offline, 5,000 notes on disk |
| `reference/specs/t7-search.spec.ts` | `pnpm ref` | layout on `Search.dc.html` first, then on the app (`reference/SPECS-T7.md`) |
| helpers, not tests | | `test/fixtures/gen-5000.ts`, `test/t7-fixtures.ts` (the hand-checked set `HAND`), `test/t7-oracle.ts`, `test/t7-ui.ts`, `reference/t7-fixture.ts`, `reference/t7-design-shim.ts` |

The generator (`test/fixtures/gen-5000.ts`) is listed under the ticket's Build 4. It is test support and is written, so the timing tests have something to run on; the Coder does not write it. No new dependency is named by a test; `minisearch` is pre-approved in `PLAN.md`, but the tests only use the modules below, so any engine that meets this contract passes.

## Matching (the rules every test is judged by)
- **Tokens:** maximal runs of Unicode letters and digits, lower-cased (`/[\p{L}\p{N}]+/gu`). `11-1/4` is `11`, `1`, `4`; `#pump-inline` is `pump`, `inline`.
- **Fields** (ticket Build 1): the title (T2 `titleOf`: front matter `title`, else the first level-1 heading, else the file name), the aliases, the tags (T2 `collectTags`, front matter and inline, lower case), the headings (any level) and the body. Other front matter keys (`id`, `created`, `updated`, `owner` …) are not indexed.
- **A note matches a query** when **every** query token is a **prefix of a token** of some field of the note (A: all words must be in the note, in any fields and any order; as-you-type prefix on every word; no match inside a word, `ump` finds nothing; no typo tolerance). Case never matters.
- **`#tag` in the query (A, the design's placeholder "Search titles, text, #tags, [[links]]" and its empty text "Try a #tag")**: a word that starts with `#` (after a space or at the start, up to the next space) is not a word but a tag filter, as the tag filter below, and combines with the rest by AND. A lone `#` is nothing. `[[links]]` is not specified (not tested).
- **Rank (A):** a hit's **class** is the strongest field in which at least one query word has a prefix match, in the ticket's order: **title, alias, tag, heading, body**. A better class always ranks above a worse one (a title word once beats a body word six times). Within a class: more matching fields and words first (the engine's score); then equal score: title (case-insensitive), then path (UTF-16 order). The order is the same whatever order the notes were added in. With **no words** the filters alone list notes by title (case-insensitive), then path.
- **Matching lines (A):** the lines of the **body** (never the front matter, so a click always lands on a line the editor shows) that hold a token starting with any query token, in file order; **at most 5 are listed** (`MAX_MATCH_LINES`), `matchCount` is how many there are. A line's number is the 1-based **whole-file** line (front matter and its fences counted, a BOM not; as T6's `data-line`). `text` is the line as written without its line end (CRLF read as LF). `ranges` are `[start, end)` offsets into `text`: for each word that starts with a query token the range covers the longest such token (the typed prefix), not the whole word. A note found only by alias, tag or front matter title has no lines. The heading line of a heading match is a line.
- **Filters (A):** `scope` (`local` / `shared`); `library` (a library id); `folder` (a library-relative folder: the notes in it and below it; a whole folder name, `Proj` is not `Projects`; a trailing `/` is ignored; with no `library` it means that folder in every library); `tag` (one tag, any case, with or without `#`: the notes that carry it **or a tag below it**, `plant` covers `plant/line-3` but not `plants`, `pump-inline` or `pumping`); `updatedFrom` / `updatedTo` (`YYYY-MM-DD`, **whole days in UTC of the front matter `updated`, both ends included**: `2026-12-13T23:59:59Z` is still the 13th; a note with no `updated` never passes a date filter). Filters combine with AND, and with the words. The UI keeps `filters.tag` normalised (no `#`, lower case) and `filters.folder` without a trailing `/`.
- **Quick open (A), `quickOpen(query, { recent, limit })` → `{ hits, create }`**, `limit` default 20:
  - Empty query: the notes in `recent` (newest first, as given; any that is not in the index is skipped) with `via: "recent"`, then every other note by title (case-insensitive), then path; cut at `limit`.
  - Otherwise each note is tried by three strings: its **title**, each **alias**, its **path without `.md`**. A string matches with a **strength**: 0 equal to the query (any case), 1 starts with it, 2 contains it, 3 holds its non-space letters in order (fuzzy: `pmpskd` finds `Pump skid notes`). The note's hit is its best string: lowest strength, then field (title, alias, path). `via` names that field, `matched` is that string as written, `ranges` mark the typed text in it (strengths 0 to 2; none for fuzzy).
  - Order of hits: strength, then field, then **recent first** (in recent order), then the shorter matched string, then title, then path. One hit per note.
  - `create` is the trimmed query when it is not empty and **no note has it as its title, an alias or its file name (with or without `.md`), any case**; else `null`. It does not depend on the hits.
- Hit shape: `SearchHit { library; path; scope; title; titleRanges; matches: MatchLine[]; matchCount }`, `QuickHit { library; path; scope; title; via: "title" | "alias" | "path" | "recent"; matched; ranges; recent: boolean }`.

## `src/search/engine.ts` (pure: no disk, no Electron, no worker; the worker, A, wraps it)
```ts
export const SEARCH_INDEX_VERSION: number            // a positive integer
export const MAX_MATCH_LINES: 5
export type Range = [number, number]
export interface NoteKey { library: string; path: string }
export interface NoteSource extends NoteKey { scope: "local" | "shared" }
export interface SearchFilters { scope?: "local" | "shared"; library?: string; folder?: string; tag?: string; updatedFrom?: string; updatedTo?: string }
export interface MatchLine { line: number; text: string; ranges: Range[] }
export interface SearchHit { library: string; path: string; scope: "local" | "shared"; title: string; titleRanges: Range[]; matches: MatchLine[]; matchCount: number }
export interface QuickHit { library: string; path: string; scope: "local" | "shared"; title: string; via: "title" | "alias" | "path" | "recent"; matched: string; ranges: Range[]; recent: boolean }
export interface SearchIndex {
  update(source: NoteSource, text: string | Uint8Array | null): void   // add or replace a note; null removes it (an unknown path: nothing happens). Bytes are UTF-8 (BOM, CRLF allowed; invalid bytes never throw)
  move(library: string, from: string, to: string): void                  // = remove `from`, add `to` with the same text and scope
  removeLibrary(library: string): void
  size(): number
  has(key: NoteKey): boolean
  search(query: string, filters?: SearchFilters): SearchHit[]            // ranked as above; [] for no words, no #tag and no filter
  quickOpen(query: string, opts?: { recent?: NoteKey[]; limit?: number }): { hits: QuickHit[]; create: string | null }
  snapshot(): unknown                                                    // plain JSON, canonical: equal for an index built from the files and one kept up to date, whatever the insertion order
  serialize(): string                                                    // the cache text, deterministic: the same notes give the same text
}
export function createSearchIndex(): SearchIndex
export function loadSearchIndex(serialized: string): SearchIndex | null // null (never a throw) for empty, not JSON, truncated, not an object, no numeric `version`, a `version` that is not SEARCH_INDEX_VERSION, or damaged content
```
`serialize()` is JSON whose top level is an object with a numeric `version` equal to `SEARCH_INDEX_VERSION` (the tests change that one key to prove "another version"); everything else in it is the Coder's. A loaded index is a full index: it can be updated and searched.

## The cache (ISSUES 7: per PC, never in a library, never synced)
- **Where:** `<userData>/search-index/index.json` (A: one file, written by the main process; the renderer builds and reads the index). Written after a build and after changes (debounced; the tests allow 20 s from the first build), atomically (temp file in that folder, then rename; the folder holds only `index.json` when idle).
- **Bridge (A):** `window.distill.searchCache = { load(): Promise<string | null>; save(text: string): Promise<void> }`, IPC `distill:search-cache:load` / `distill:search-cache:save`, both only for the app's own page, `save` only for a string. `load` answers `null` when there is no file (nothing is created), and the file's text as it is otherwise (the renderer judges it). `platform.searchCache` over it (`src/platform/`); the desktop platform answers `null` / does nothing when the bridge has no `searchCache` member (the browser tests' fakes); the web stub rejects "not available on web". Bridges without the member: the index is built from the files at every start and `source` is `"files"`.
- **Start (A):** the app loads the cache if there is one (`loadSearchIndex`), shows its results at once, and **brings it up to date from the files**: it reads every note of the reachable libraries (T6's `libraries().notes` and `store.read`, never `store.list`, never a write) and updates what differs by **content** (T3's local `rev` is a content hash; time and size are not trusted: a same-size, same-time edit is found). Notes in the cache that are no longer in a library are removed; new ones added. A cache that is missing, empty, damaged or of another `version` is not used: the index is built from the files and a good cache is written over the bad one. The results after any of these are the results of the files.
- **Nothing is written into a library** by indexing or searching (the folders are byte for byte what they were, `.distill/` included).

## What the index follows (kept current, ticket Build 1)
Built from the T6 index's notes (all notes of the reachable libraries) and kept current from: the T3 watcher events (`window.distill.watch`, which for a Shared library is T8's change feed), the app's own saves, creates, renames, moves, deletes and transfers, and the 4 s `libraries()` poll. A change shows in the panel within **5 s** (the tests' bound; the T6 index's 3 s is fine) and an open panel or palette refreshes by itself, no retyping.
- **Trash** (`.distill/trash/…`) is never indexed (the library listing already leaves hidden folders out).
- **Shared, host unreachable (A):** the index keeps the notes it has for that library and results from it carry `offline-flag` (text `offline`), as the sidebar's items do; `indexedNotes` counts them. In Electron the notes come from T8's cache (`libraries()` lists the cached notes of an offline Shared library and `read` answers from the cache): started with the host down, with or without an index cache, the Shared notes are searchable and flagged. A note typed offline (T8 queues it) is found at once. Back online the flags go (within 15 s in the tests).
- **State:** `__distill.state().search = { query, filters, results, indexedNotes, lastBuildMs, source }` (version stays 1; `reference/HOOK.md` gets the row; a fresh plain object per call):
  - `query`: the Search panel's text (`""` when none); `filters`: `{ scope: "all" | "local" | "shared"; library: string | null; folder: string | null; tag: string | null; updatedFrom: string | null; updatedTo: string | null }`, exactly these keys, defaults `"all"` and `null`.
  - `results`: the number of **notes** the panel's search matches (not the number rendered); `0` when there is no query and no filter.
  - `indexedNotes`: notes in the index (reachable libraries, plus an unreachable Shared library's kept notes). `lastBuildMs`: milliseconds the last full build or cache load took (`null` before the first).
  - `source` **(A, one key beyond the ticket's shape)**: `"cache"` when this run's index started from the cache file (and was then brought up to date), `"files"` when it was built from the files (no cache, damaged, another version, no bridge member), `null` before the first. It is what lets a test tell a rebuild from a load.
  - `state()` before anything is indexed: `{ query: "", filters: defaults, results: 0, indexedNotes: 0, lastBuildMs: null, source: null }`.

## Quick open (Ctrl+K, replaces T4's stub)
A palette in the design's frame (`Search.dc.html`, `reference/SPECS-T7.md`). `Ctrl+K` anywhere (also in the editor, where it types nothing) and the `quick-open` button open it; `Escape`, a click on the scrim, or opening a note closes it; the focus goes back to where it was. The sidebar's stub notice and its text go.
| Where | Contract |
| --- | --- |
| `quick-palette` | `role="dialog"`, `aria-label="Quick open"`; over the viewing area; the box of the design |
| `quick-scrim` | the veil behind it, over the viewing area (not the left sidebar) |
| `quick-inputrow`, `quick-input` | the top row; the text box, focused on open, empty on open |
| `quick-count` | "`n` results" (`1 result`), n = rows shown (at most 20: `limit` 20, A); the time after a ` · ` is optional |
| `quick-esc` | the key cap, text `Esc` |
| `quick-list` | `role="listbox"`, the scrolling list; `quick-row` (`role="option"`, `aria-selected`; the first is selected on open and after every change of the text) holds `result-title` (the note's title), `result-badge` (`LOCAL` / `SHARED`), `result-path` (the library's name, `/`, the note's path), `offline-flag` for a Shared note of an unreachable host, and for an alias hit `quick-matched` (text contains the alias). Attributes: `data-library`, `data-path`, `data-via` (`title` `alias` `path` `recent`), `data-recent` (`"true"` / `"false"`) |
| `quick-create` | `role="option"`, `aria-selected`, last in the list, text contains `Create note` and the typed title; shown when `create` is not null; it is selected (and Enter creates) when there are no rows |
| `quick-footer` | the hints, text contains `move`, `Enter open`, `Ctrl+Enter open …` (the design says "beside"; a new tab here, A) |
- **Keys:** `↑` / `↓` move the selection (first and last: either stop or wrap), `Enter` opens the selected row **as a sidebar click does** (focus the note's tab if it is open, else a new tab), `Ctrl+Enter` opens it in **a new tab even when the note is already open** (T5 `workspace.open(…, newTab = true)`). Opening puts the note at the top of Recent.
- **Create note (A):** `Enter` on `quick-create` (or a click) makes the note at once: in the **selected folder** (T4's `state().sidebar.selected`: a folder; for a selected note, its folder; with a library root, its root), else where T4's New note goes (first reachable Shared library's root, else the first Local library with T4's notice). File name = T2 `fileNameFor(title)` + `.md`, a taken name ` 2`, ` 3`; contents = T2 `stampForSave` front matter (`id`, `created`, `updated`) and the body `# <title as typed>\n`. It opens in a tab (T5), the editor focused with the caret at the end; the tab is not dirty after the create; one `create` and no other write. `Escape` creates nothing.
- Nothing is written by opening, typing in or closing it.

## Search panel (Ctrl+Shift+F, replaces T4's stub and T6's tag-click list)
In the left sidebar (`[data-col="left"]`), **in place of the library tree area** (Recent, Pinned, LOCAL / SHARED, Tags; A): the top row, `New note`, `Quick open` and `Search` stay; the footer stays at the bottom. `Ctrl+Shift+F` anywhere (also in the editor, where it types nothing), and the `Search` button (a button named `Search`, now with `aria-pressed`) open it with the box focused; a collapsed sidebar expands. `Escape` in the box, or the `Search` button again, closes it: the tree is back as it was (`state().sidebar` unchanged). **Query and filters are kept while it is closed (A)**, not across a restart.
| Where | Contract |
| --- | --- |
| `search-panel` | the panel (`role="search"`, `aria-label="Search"`), at most 281 px wide, no sideways scroll; the results scroll inside it |
| `search-input` | the text box; every input updates the results (debounce short enough for the 1 s budget) |
| `search-count` | "`n` results" / "`1 result`", n = `state().search.results`; "0 results" when nothing matches; not rendered with no query and no filter |
| `search-empty` | exactly `No notes match. Try a #tag or fewer words.` when there is a query or a filter and no result; absent otherwise |
| `scope-chip` | three buttons in the order All, Shared, Local (`data-scope` `all` `shared` `local`; text may add ` · <host>`), `aria-pressed` on the chosen one; the look is the design's |
| `filter-library` | a `<select>`: first option `value=""` text `Any`, then one per library in list order (`value` = id, text = name) |
| `filter-folder` | a text input (a library-relative folder path); `filter-tag` a text input (a tag, with or without `#`); `filter-updated-from`, `filter-updated-to` are `<input type="date">` (`YYYY-MM-DD`) |
| `filters-reset` | a button, `Reset filters`: scope All, the rest empty; the query stays |
| `search-results` | the list of notes (T6 `tag-results` / `tag-result` are gone) |
| `result-group` | one note: `data-library`, `data-path`, `data-active` (`"true"` on the active one); holds a head with `result-title` (the note's title; the matching part of it in `result-mark`), `result-badge`, `offline-flag` (an unreachable Shared host), `result-path`, one `result-line` per matching line (at most 5), and `result-more` ("+65 more lines": text matches /\d+ more/) when `matchCount` is above what is listed |
| `result-line` | a button, `data-line` = the whole-file line number; its text is the line and nothing else (no number) in `result-snippet`, with each range in a `result-mark` (`<mark>`) holding the matched part as written |
- **Order and content:** ranked as in "Matching"; the first note is active; `↓` / `↑` in the box move the active note; `Enter` opens it at its **first matching line** (no line: the top); `Ctrl+Enter` the same in a new tab. A click on a `result-line` opens the note (focus its tab if open, else a new one) with the **caret on that line, the line in view** (T5's `workspace.open(…, line)`); a click on `result-title` opens the note. The panel stays open and keeps its results.
- **Render cap (A):** at most `RENDER_LIMIT` = **100** notes are drawn; `search-count` and `state().search.results` still say how many matched; when more, `search-truncated` is shown and its text contains `100` and the total (no thousands separator).
- **Tag click (T6 → T7):** a click on a `tag-label` of the left Tags tree, or a `note-tag` chip of the right panel, opens the panel with the tag as `filter-tag` (normalised, `plant`), an **empty query**, the other filters as they were reset (A: it clears the query and the other filters), and lists the notes that carry the tag or a tag below it, by title.
- Typing in the box, or a filter, writes nothing.

## Timing
Ticket bullet 1, with the 5,000 notes of `test/fixtures/gen-5000.ts` (seeded; invented words from a lorem and an engineering list; every path unique; 20 notes with `vexillum` in the title, 40 with `quibbleframe` in the body, `pump` in thousands): warm index, **a title query and a body query each show their results in under 1 s**, **measured from the `input` event of the box to the moment `search-count` reads the right number and the right number of notes are drawn** (browser and Electron), or in unit from the call to its return (`search` and `quickOpen`, every filter kind, three runs each, the worst counts). The budget is not relaxed; it is measured in the cloud runner. The first build of 5,000 notes has no budget of its own in the e2e beyond its wait (200 s browser, 400 s Electron) and a minute in unit. A restart that loads the cache answers the same.

## Numbers the tests compute (never typed twice)
Every set of notes of the generated library, and every count of "pump", comes from the slow oracle (`test/t7-oracle.ts`) over the files. The hand-checked set (14 notes) is the one place where answers are typed: `HAND` in `test/t7-fixtures.ts`, and `test/t7-support.test.ts` checks every row of it against the oracle, so a mistake in the table fails there, not in the app.

## Choices (A) that the Planner or Grant may want to see
1. **Design vs spec (ISSUES row):** the design's one palette is split into the spec's two surfaces (palette for Quick open, sidebar panel for Search). The design's chips "Notebook / Tag / Updated / Has" become the spec's library, tag and date filters plus a folder filter; "Has" is not built.
2. Rank classes (title, alias, tag, heading, body, strict) and Quick open's strength / field / recent order, as above.
3. `#tag` in the query is a tag filter (the design's placeholder and empty text).
4. Dates are whole UTC days of front matter `updated`; no `updated`, never in a date range.
5. Lines are body lines only, at most 5, whole-file numbers.
6. `state().search.source` (one key beyond the ticket's shape) and the normalisation of `filters.tag` / `filters.folder`.
7. The cache path and the bridge's names; the cache is brought up to date from the files at every start, by content.
8. The panel replaces the tree area, keeps its query while closed, caps what it draws at 100 notes, and a tag click resets the other filters.
9. Quick open: 20 rows, `Enter` = sidebar click, `Ctrl+Enter` = always a new tab; Create note at once in the selected folder (T4's rule), no dialog.
10. Offline Shared results are flagged `offline` (the tree's flag), also from the T8 cache after a restart.
11. Not tested: the worker itself (A in the ticket: a test cannot tell a worker from the main thread except by a long build blocking the page, which is not asserted), `[[link]]` queries, phrase queries, typo tolerance, search of attachments, Ask across notes, phone layout (T13), the palette on a collapsed sidebar, Quick open over an unreachable Shared library that was never indexed.

## Round 2 (Lydia, tests first; Planner approved the scope, review r1 should-fix 1, 3, 4, 5)
Nothing above changes. New files and tests: `e2e/t4-sidebar.spec.ts` and `e2e-electron/t4-sidebar.spec.ts` (5), `test/t7-cache-round2.test.ts` (4), `e2e-electron/t7-round2.spec.ts` (3 and 1).

**5. T4 rule 6 (guards, green now).** `sidebar.selected` persists per device. Browser: "the selected note is remembered per device …", "the selected folder is remembered per device …" (click, `page.reload()`, `selected` unchanged and the row `aria-selected`). Electron: "the selected note and the selected folder are remembered across a restart". Checked: with `this.mem.selected = null` put back in the `Sidebar` constructor (a throwaway edit, reverted) all three fail.

**3. Notes of an unreachable Local library (red now).** A Local library whose folder is missing or unreadable (`state().libraries[].reachable === false`) keeps its notes in the index (as now) and:
- a `result-group` of such a note has `data-unreachable="true"` and holds an `unreachable-flag` with the text `unreachable`; groups of reachable notes have neither; it is **not** `offline-flag` (that stays for a Shared host that is down, and the two never appear together on a Local note) (A: names and text);
- a Quick open `quick-row` of such a note holds the same `unreachable-flag` (A);
- a click on its `result-title` or a `result-line`, or `Enter` on it as the active result, opens **no tab** and shows a `search-notice` inside `search-panel` that names the library and matches `/not reachable/i` (the Sidebar's `unreachableText` wording; A: test id); in Quick open `Enter` shows a `quick-notice` with the same text and opens no tab (A: test id);
- once the folder is back (restart) there is no flag and the note opens.
Tests: `e2e-electron/t7-round2.spec.ts` "[T7-r2-3] …" (two). Not tested: a notice's timeout, the same for Shared (T8 already flags it).

**1. Start-up with 5,000 notes and the tree visible (red now).** `e2e-electron/t7-round2.spec.ts` "[T7-r2-1] …": 5,000 notes on disk (`gen5000`), the tree shown (no panel), observed from the moment the tree is there while the index is still below 5,000; a 10 ms timer in the page records the longest gap; for 45 s, one key press every ~150 ms goes into Quick open (the box focused), each timed from `keydown` to two animation frames after the box holds the change. Asserts, (A) all three thresholds:
- **worst gap ≤ 500 ms** (Farengar r1: panel-open build 181 ms worst; tree visible before the fix 0.8 to 2.3 s);
- **worst keypress-to-render ≤ 300 ms** (r1: typing 56 to 108 ms with the panel open; before the fix about 1,000 to 1,400 ms here);
- more than 20 presses answered in the 45 s (the page was not frozen);
- then the index **completes** (5,000 notes, up to 800 s; the budget is the responsiveness, not the build time), `source` is `files`, and a title-needle search finds its `titleNeedleCount` notes.
Today the first assertion that is reached fails with a worst keypress of about 1.0 to 1.4 s. The cache/restart path is not part of this test.

**4. Cache saves (red now).** `test/t7-cache-round2.test.ts`, main-process `distill:search-cache:save` / `:load`:
- two or three `save` calls made without waiting for each other, the first the biggest: the **last one asked is the text on disk** (five rounds with a 48 MB first text, and a three-save case); all resolve `ok`, no `.index-*.tmp` left, the folder holds `index.json` only; a failed save (not a string) does not stop later saves (guard, green now);
- a leftover `.index-<pid>-<n>.tmp` (a crash between write and rename): `load` never answers it (no `index.json`: `null`; with one: the `index.json` text), and **`load` removes every `.index-*.tmp`** in the folder (A: removal at load, the review's suggestion; "ignored" alone would not pass); other files in the folder stay; a later `save` then `load` answers that save.
