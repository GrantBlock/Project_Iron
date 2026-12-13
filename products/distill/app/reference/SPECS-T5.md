<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Reference specs for T5: the editor screen (Lydia, before the code)

Same harness as `SPECS.md` (T1): `specs/t5-editor.spec.ts` runs on the design screen (`Main.dc.html` with `TabBar.dc.html`, served over http, never edited) and then on the app (`pnpm ref`). `t5-fixture.ts`, `t5-design-shim.ts` and `specs/t5-editor.spec.ts` are Lydia's; `fixture.ts`, `targets.ts` and `proto-shim.js` are untouched. The design side is green now; the app side goes green with T5.

## What the fixture does
- design: loads `proto-shim.js` (T1) and `installT5DesignShim` (adds the T5 ids below to the design's DOM at run time), then the page. The screen already is the "Conveyor retrofit" note with five tabs, one dirty.
- app: injects the in-memory `window.distill` bridge of `test/t5-fake-bridge.ts` (see `test/T5-CONTRACT.md`, "The bridge") with the seed notes of `test/t5-fixtures.ts`, opens "Line 3 guides" and then "Conveyor retrofit" by clicking their `note-row`s, and clicks the "Target speed" line so the cursor is on it. `makeDirty` holds the bridge's writes and types a letter, so a tab stays unsaved.

## Test ids both targets must have (new in T5)
| test id | Element | App provides | Design shim adds |
| --- | --- | --- | --- |
| `tablist` | the strip that holds the tabs, the + button, the sync pill | the `role="tablist"` container in the header (it has no test id in T1) | the TabBar row |
| `tab` | one open note's tab (`role="tab"`, `aria-selected`) | one per `state().tabs` entry | each `<a>` of the TabBar; `aria-selected` from its weight |
| `tab-dirty` | the unsaved dot inside a tab, only while dirty | yes | the 6 px dot of the dirty tab |
| `tab-close` | the close button inside a tab | `aria-label="Close tab"` | the x of the selected tab |
| `editor-toolbar` | the one toolbar row above the page | `role="toolbar"` | the ribbon row |
| `editor-page` | the page column that holds the editor (the card in the design) | wraps `editor` (and nothing wider than the column) | the 680 px white card |
| `status-bar` | exists since T1 | yes | the StatusBar row |
The "New tab" button is found by role and name (`aria-label="New tab"`, as in T1 and in the design).

## Specs
| Spec | Checks |
| --- | --- |
| tabs row | at least two tabs; 26 to 36 px high, 40 to 230 px wide; left to right without overlap; one baseline (3 px); inside `tablist` |
| selected tab | exactly one `aria-selected="true"`, it holds "Conveyor retrofit", and it differs from an unselected one in background, weight, colour or height |
| + button | right of the last tab, vertically within the strip (4 px) |
| dirty dot | 4 to 10 px, round (square box), background = `state().accent` (`#5C7474`), inside a tab |
| toolbar | 36 to 44 px high, below `tablist`, above `editor-page`, at least six buttons, each inside the row |
| page | 600 to 720 px wide, centred in `col-view` (12 px), title (first "Conveyor retrofit" in the page) 24 to 36 px and weight 600+ |
| status bar | 22 to 32 px high, below `col-view`, at least as wide, text matches `\d+ words?` |
| live preview | the page text has `==42 ft/min==` and `[[Line 3 guides\|guide]]` (cursor line) but not `[[VFD sizing]]` (other line shows "VFD sizing") |
| tasks and callout | four checkboxes, the first checked; "Shutdown window is fixed." is on the page |
