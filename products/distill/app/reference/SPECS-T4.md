<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Reference specs for T4: the left sidebar (Lydia, before the code)

Same harness as `SPECS.md` (T1): `specs/t4-sidebar.spec.ts` runs on the design screen (`Main.dc.html` with `LeftNav.dc.html`, served over http, never edited) and then on the app (`pnpm ref`). `t4-fixture.ts`, `t4-design-shim.ts` and `specs/t4-sidebar.spec.ts` are Lydia's; `fixture.ts`, `targets.ts` and `proto-shim.js` are untouched. The design side is green now; the app side goes green with T4.

## What the fixture does
- design: loads `proto-shim.js` (T1) and `installT4DesignShim` (adds the ids below to the design's DOM at run time), then the page.
- app: injects the T4 in-memory bridge (`test/t4-fake-bridge.ts`, seed `t4Seed()`: Local "Plant Notes" and "Shop notes", Shared "Plant") and opens no note.

## Test ids both targets must have (new in T4)
| test id | Element | App provides | Design shim adds |
| --- | --- | --- | --- |
| `app-header`, `collapse-left`, `distill-mark`, `col-left`, `col-view` | T1 | the top row of the left sidebar (ISSUES 13) | LeftNav's top row |
| `new-note` | the New note button (filled accent) | the button named `New note` | "New page" (its left half) |
| `quick-open` | the Quick open row, text contains `Ctrl K` | the button named `Quick open` | "Search all notes  Ctrl K" |
| `library-list` | the container of the library headers and their trees | T3 id | the NOTEBOOKS list |
| `library-header` | one per library: arrow, name, `scope-badge`; `aria-expanded`, `data-scope` (`local`/`shared`); a click collapses its tree | T4 contract | each notebook's button (`data-scope` from its badge: SHARED = shared, else local) |
| `scope-badge` | the badge inside a header, last child, at its right end | text `Local` / `Shared` | the notebook's badge |
| `tags-heading` | the Tags heading | the `Tags` heading | the TAGS label |

## Specs
| Spec | Checks |
| --- | --- |
| order | top row above New note above Quick open above the library list above Tags above the Appearance button, which is in the lower 160 px of the column |
| top row | mark within 30 px of the left edge, name right of the mark, collapse button in the last 60 px, name left of the button |
| New note / Quick open | 8 px margins inside the column, 28–44 px high, New note background `#5C7474`, Quick open not, text `Ctrl K`, Quick open below New note |
| badges | at least two headers, one `shared` and one `local`; header 24–42 px, badge at most 22 x 90 px at the right end; Shared badge background accent, Local not |
| collapse | clicking a header flips `aria-expanded` and moves the next header up; clicking again restores it |
| column | 800 px or more high, background differs from the viewing area |

## Differences (ISSUES.md, row for T4)
The design has Notebooks with coloured Sections, Quick actions, a scope filter (All / Shared / Local), a storage bar and no Recent, Pinned or Local/Shared group headings; its Local badge shows the device (`PC-1`) or `OBSIDIAN`. The app follows the spec (LOCAL and SHARED groups, `Local` / `Shared` badges, Recent, Pinned) in the design's layout and colours. The specs above check only what both have.
