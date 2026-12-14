<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Reference specs for T7: the search palette and results (Lydia, before the code)

Same harness as `SPECS.md` (T1): `specs/t7-search.spec.ts` runs on the design screen 2 (`Search.dc.html`, served over http next to `Main.dc.html`, never edited) and then on the app (`pnpm ref`). `t7-fixture.ts`, `t7-design-shim.ts` and `specs/t7-search.spec.ts` are Lydia's; `fixture.ts`, `targets.ts` and `proto-shim.js` are untouched (the T7 fixture does not load `proto-shim.js`: it needs a right panel that this screen does not draw). The design side is green now (10 of 10); the app side goes green with T7.

## Design and spec differ (for the Planner; ISSUES, Lydia's T7 row)
The design draws **one** palette for Quick open (titles) and full-text search, with the filter chips and matched lines inside it ("one box for Quick open (titles) and full-text search"). SPEC "Screens and layout" and the T7 ticket put **full-text search in the left sidebar** (Ctrl+Shift+F) and **Quick open** in a palette (Ctrl+K). The spec wins, so the app is checked on two surfaces against the one design screen: the **palette** (Ctrl+K) against the design's frame, input row, footer and rows (title, badge, path); the **Search panel** (Ctrl+Shift+F) against the design's chips, matched lines with marks, count and empty text. The design's other chips (Notebook, Tag, Updated, Has: task · image · ink) are not specified: the spec's filters are scope, library, folder, tag and date; "Has" is not built (A).

## What the fixture does
- design: `installT7DesignShim` adds the ids below at run time (and again after every re-render) to `Search.dc.html`, whose own script starts with the query "guide" and the scope "All".
- app: the T4 fake bridge seeded by `test/t7-fixtures.ts` (14 notes in three libraries). `openPalette()`: Ctrl+K and "guide". `openSearch()`: Ctrl+Shift+F and "guide", waits for two notes with a mark. `typeQuery()` types into the open surface's box. `rows()` / `count()` are `quick-row` / `quick-count` on the design, `result-group` / `search-count` on the app.

## Test ids both targets must have
| test id | Element | App provides | Design shim adds |
| --- | --- | --- | --- |
| `col-left` | the left sidebar | T1 | the LeftNav root (the collapse button's row's parent) |
| `quick-palette` | the 720 px box | the dialog of Ctrl+K | the absolutely placed box |
| `quick-scrim` | the veil behind it | a full-area overlay over the viewing area | the `inset:0` sibling |
| `quick-inputrow`, `quick-input` | the top row, its text box | row and `input` | `#q` and its parent |
| `quick-count` | "7 results · 38 ms" (the app: "n results", the time is optional) | span | the mono span after the box |
| `quick-esc` | the Esc key | span or `kbd` reading `Esc` | the "Close search" link |
| `quick-list`, `quick-row` | the scrolling list, one result | listbox, options | the scrolling div, the row links |
| `result-title`, `result-badge`, `result-path` | in a row: the title (14 px, 600), the SHARED / LOCAL badge, the place (mono 11 px) | spans (the badge's text is upper case by text or `text-transform`) | the title line, the badge inside it, the last mono span |
| `quick-footer` | the key-hint strip | div | last child |
| `scope-chip` (`data-scope` `all` `shared` `local`) | a filter chip | in the Search panel: three buttons, in this order | the three buttons of the chip row |
| `result-snippet`, `result-mark` | a matched line's text, a matched word | in the Search panel: inside `result-line` / `result-group` | the 13 px span, the `mark` |
| `search-empty` | the "No notes match" text | Search panel | the centred div |
| `search-count`, `result-group` | the Search panel's count and its notes | Search panel | (not needed: the design's `quick-count` and `quick-row` stand in) |

## Specs
| Spec | Checks |
| --- | --- |
| frame | 718 to 722 px wide at 1440; top 76 to 100 px from the window top; centred in the area right of the left sidebar (14 px); 1 px border, radius 8 to 14, shadow, clipped, light ground |
| scrim | starts at the sidebar's right edge, runs to the right edge, at least 600 px tall; black at alpha .20 to .36 |
| input row | box 16 px; count then Esc to its right, Esc 8 to 22 px from the palette's right edge; count mono 10.5 to 12 px reading "n results"; Esc mono, bordered, radius 3+; the row is 44 to 58 px with a line under it |
| rows | title 14 px bold; badge on its line, mono 8 to 10.5 px bold, radius 2+; path under the title in mono 10.5 to 12 px; the chosen row has a ground of its own, the next has none |
| badges | SHARED is the accent #5C7474 with light text; LOCAL a pale ground with dark text |
| footer | under the list, inside the box, full width, 1 px line above, a ground different from the box's, mono 10.5 to 12 px, hints "move", "Enter open", "Ctrl+Enter open …" |
| chips | All, Shared, Local in a row, 12 px, pill radius 10+; the chosen one dark (luminance <= .2) with light text; the others bordered, light ground, dark text |
| scope click | clicking Local makes it the dark one and leaves only LOCAL rows |
| matched line | 13 px, line height 19 to 20.5 px, muted text (luminance .2 to .45); the mark reads "guide", yellow ground (r 235+, g 220+, b 110 to 200), dark text, 1 px side padding; the line is under the title, the place under the line |
| count, empty | count in mono, 12 px or less, "n results"; with no match the design's words "No notes match. Try a #tag or fewer words.", centred, 13 px, muted, 20 px padding at the top, and the count reads "0 results" |
