<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Reference specs for T8: the Jolt conflict window (Lydia, before the code)

Same harness as `SPECS.md` (T1): `specs/t8-conflict.spec.ts` runs on the design screen 7 (`Conflict.dc.html`, served over http next to `Main.dc.html`, never edited) and then on the app (`pnpm ref`). `t8-fixture.ts`, `t8-design-shim.ts` and `specs/t8-conflict.spec.ts` are Lydia's; `fixture.ts`, `targets.ts` and `proto-shim.js` are untouched. The design side is green now; the app side goes green with T8.

## What the fixture does
- design: loads `proto-shim.js` (T1) and `installT8DesignShim` (`t8-design-shim.ts`), which adds the ids below to the screen's DOM at run time, also to the Merge… step when the spec clicks Merge…. The page is `Conflict.dc.html` in the folder of `Main.dc.html` (`targetUrl.replace("Main.dc.html", "Conflict.dc.html")`).
- app: injects the T4 multi-library bridge with a Shared library "Plant" holding `Projects/Conveyor retrofit.md`, adds the T8 sync fake (`test/t8-fake-bridge.ts`), opens the note from the sidebar and raises a conflict on it (`__t8sync.set(snapshot)`); the window opens by itself (test/T8-CONTRACT.md "The conflict window"). The versions in it are `WIN_BASE`, `WIN_MINE`, `WIN_THEIRS` of `test/t8-fixtures.ts`: two changes that do not overlap and one that does.

## Test ids both targets must have
| test id | Element | App provides | Design shim adds |
| --- | --- | --- | --- |
| `conflict-window` | the panel | the dialog | the absolutely placed panel |
| `conflict-titlebar` | the strip along its top | the title row | the 40 px strip |
| `conflict-title` | "Jolt · Conflict" | a bold span | the `b` |
| `conflict-path` | library name and note path | a span | the span after the title |
| `conflict-revs` | "base rev … · server rev …" | a mono span at the right | the last span of the strip |
| `conflict-mine`, `conflict-theirs` | each column's header ("This PC · pc-1", "Netting · from pc-2") | header div | first child of each column |
| `conflict-mine-text`, `conflict-theirs-text` | each version's text | `pre` | the column's `pre` |
| `conflict-change` | a changed line inside a text | block span | the coloured block spans |
| `conflict-footer`, `conflict-summary` | the button row, its summary text | divs | the row and its first span |
| `conflict-copy`, `conflict-merge`, `conflict-overwrite` | the three buttons | buttons | buttons by text |
| `conflict-merge-view`, `conflict-merge-intro`, `conflict-merged-text` | the merge step, its first line, the pre-filled text | divs / `pre` | the step's container, intro and `pre` |
| `merge-overlap`, `keep-mine`, `keep-theirs`, `keep-both`, `merge-overlap-preview` | the box for the one overlap, its three choices, the text of the choice made | box, buttons, `pre` | by text |
| `conflict-back`, `conflict-save-merged` | the merge step's buttons | buttons | buttons by text |
| `tab-conflict` | the badge in the note's tab | span | the "CONFLICT" span |
| `sync-pill` | the pill at the right of the tab strip | the T1 pill (text "Conflict · 1") | the pill div |
| `conflict-banner` | the strip above the page | div | the 36 px strip |

## Specs
| Spec | Checks |
| --- | --- |
| window | 800 to 1100 px wide, inside the 1440 x 900 screen, 1 px border, radius 8 px or more, shadow, clips its corners |
| title bar | 36 to 44 px; "Jolt · Conflict" bold 12 to 14 px; the path (ends `.md`, has a folder part); revisions in mono 10 to 12.5 px, 8 to 20 px from the right edge; one line, centred |
| versions | side by side, same top, widths within 8 %, filling the window; headers above; "This PC · pc-n", "Netting · from pc-n"; mono 12 to 13.5 px, line height 1.5 or more |
| changes | at least two marked lines per side, each a full-width block in its own colour |
| footer | summary at the left, the three buttons in one row in the order Save as a copy, Merge…, Overwrite, 6 to 16 px apart, 8 to 24 px from the right edge, 28 to 40 px high, 11.5 to 13 px bold |
| buttons | Merge… on the accent (#5C7474) with light text; the other two plain; Overwrite red border and text |
| badge | "CONFLICT" capitals, mono 8 to 11 px bold, light on dark red, radius 2 px or more |
| pill | "Conflict · 1", light red ground, dark red text |
| banner | "Conflict … Nothing is lost until you choose", 30 to 44 px high, light red, spans the column |
| merge step | intro, merged text (mono, 1 px border, rounded), the tinted overlap box with its three choices in one row (theirs selected: accent outline), its preview; Back at the left and Save merged version (accent) at the right, 8 to 24 px from the edges |

## Differences (ISSUES.md)
The design's result step ("Saved as a copy", "Merged", "Overwritten" with "Try another choice") is a prototype stand-in: the real choice is applied by Distill the moment it is made, so the app closes the window and shows `conflict-notice` instead (test/T8-CONTRACT.md); the specs do not check that step. The design's merge view pre-fills the changes and lists them in one text block; the design's "Keep both" adds "(pc-3)" to the second line, which the app does not (the lines are kept as they are, A). The design's banner reads "Queued edits: 1" at the right; the app may show it (not checked). The design pill sits in its own tab bar component; the app's pill is the T1 `sync-pill`.
