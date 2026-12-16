<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Reference specs for T9: the Jolt clipboard and the Local-file warning (Lydia, before the code)

Same harness as `SPECS.md` (T1): `specs/t9-integrations.spec.ts` runs on the design screens first (`Main.dc.html` with its `RightPanel.dc.html` on the Clipboard tab; `JoltPicker.dc.html`, served over http next to it, never edited) and then on the app (`pnpm ref`). `t9-fixture.ts`, `t9-design-shim.ts` and `specs/t9-integrations.spec.ts` are Lydia's; `fixture.ts`, `targets.ts` and `proto-shim.js` are untouched. The design side is green now; the app side goes green with T9.

## What the fixture does
- design (clipboard): loads `proto-shim.js` and `installT9DesignShim` (`t9-design-shim.ts`), which adds the ids below to the right panel's DOM at run time; the design opens on the Clipboard tab. design (warning): `JoltPicker.dc.html`, click the row `guide-measurements.xlsx` (the Local file), click `Link file`.
- app (clipboard): the T4 multi-library bridge plus the T9 bridge member (`test/t9-fake-bridge.ts`, agent and host both there, the clips of `test/t9-fixtures.ts`: six listable and one flagged secret), the note `Line 3 guides.md` open, the Clipboard section expanded. app (warning): the same bridge, `Handbook.md` of the Shared library open, one `Insert file` with the fake Agent answering the Local file.
- **Settle-safe (ISSUES 65, 68):** every wait ends with `document.fonts.ready`, then the y of the tagged elements equal on two reads 100 ms apart (at most 50 reads). The design page keeps moving while its web fonts load (blocked by the proxy), so no spec measures a half-settled layout.

## Test ids both targets must have
| test id | Element | App provides | Design shim adds |
| --- | --- | --- | --- |
| `clips-body` | the section's body (the title row and the cards) | the Clipboard section's `clips-body` | the clipboard container |
| `clips-title` | "Jolt clipboard" | bold text | the `b` |
| `clips-mark` | the orange square before it | a span, 14 to 22 px, orange | the 18 px span |
| `clips-group-label` | "RECENT · n" (the design also has "PINNED · n"; specs use the last) | a div | the group label divs |
| `clip-item` (`data-kind` text, code, image) | one clip card, a button | the card | the card buttons |
| `clip-text`, `clip-meta`, `clip-dot`, `clip-thumb` | the clipped text, the meta line, its dot, the image frame | spans and divs | by structure |
| `clips-hidden-note` | "n clips hidden: Jolt flagged them as secrets." | a div, only when the page dropped any (A) | the last line |
| `jolt-warning` | the amber note about a Local file | T4's warning, restyled | the amber pill after "Link file" |

## Specs
| Spec | Checks |
| --- | --- |
| title row | mark then title, 6 to 12 px apart, centred, 8 to 16 px from the panel edge; title bold 12 to 14 px; mark 14 to 22 px, radius 3 px or more, orange |
| group label | `RECENT · n`, 10.5 to 11.5 px, bold, letter-spacing above 0.2 px, muted, above its cards |
| card | 85 % or more of the body width, light ground, 1 px border, radius 4 to 8 px, padding 8 to 12 px, left aligned, 4 to 10 px between cards |
| text | 11.5 to 12.5 px, line height 1.35 or more, `white-space` keeps breaks, cut after two lines, overflow hidden; code in mono |
| meta line | dot (5 to 8 px, round), "pc-n · App", age at the right (`now`, `n min`, `n h`, `n d`), 10.5 to 11.5 px, muted, 3 to 10 px under the text |
| image card | dark thumbnail 40 to 70 px high, 80 % or more of the card width, radius 3 px or more, 4 to 10 px above the caption |
| hidden note | `n clip(s) hidden: Jolt flagged them as secrets.` (singular: `1 clip hidden: Jolt flagged it as a secret.`), 10.5 to 11.5 px, muted, within 24 px under the last card |
| warning | light amber ground, brown-amber text, 11.5 to 13 px, radius 3 px or more, text mentions Local and PCs |

## Differences (see test/T9-CONTRACT.md "Design vs spec", ISSUES)
The design selects a card first and then shows `Insert at cursor`, `Pin` and `New page`; the ticket says a click inserts at the cursor, so the app has no inline buttons, no Pin, no New page, no filter chips (All, Text, Images, Code), no Sync toggle and no PINNED group (the design's PINNED group has no ticket; A). The design's tab strip (Clipboard, AI notes, Info) is the app's four collapsible sections plus the Clipboard section (ISSUES 47). `JoltPicker.dc.html`'s window is Jolt's own (the real Agent shows it; its chrome uses Jolt's flame, as the design's own note says), so Distill draws no picker: the specs compare only what Distill shows afterwards, the Local-file warning. The design shows the warning under the linked file chip; T4's warning is a banner over the note: position is not compared.
