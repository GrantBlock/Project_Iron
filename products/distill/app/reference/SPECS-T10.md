<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Reference specs for T10: the Distill menu and the AI notes entries (Lydia, before the code)

Same harness as `SPECS.md` (T1): `specs/t10-distill.spec.ts` runs on the design screen first (`Distill.dc.html`, served over http next to `Main.dc.html`, never edited) and then on the app (`pnpm ref`). `t10-fixture.ts`, `t10-design-shim.ts` and this file are test support. Contract: `../test/T10-CONTRACT.md`.

## What the fixture does
- design (menu): loads `proto-shim.js` and `installT10DesignShim`, which adds the ids below at run time; the design opens with the menu open ("Before"). design (entries): the same page, the prototype's "After" button, which shows the AI notes tab with its entries.
- app (menu): the T4 multi-library bridge plus the T10 member (`test/t10-fake-bridge.ts`, host there), the manual note `Line 3 guides.md` open, `Distill` clicked. app (entries): the same, then `Summarize` and `Extract actions` run through the menu; the AI notes section is open.
- **Settle-safe (ISSUES 65, 68):** every wait ends with `document.fonts.ready`, then the y of the tagged elements equal on two reads 100 ms apart (at most 50 reads).

## Test ids both targets must have
| test id | Element | App provides | Design shim adds |
| --- | --- | --- | --- |
| `distill-menu` | the popover | `role="menu"` container | the 320 px popover |
| `distill-menu-label` | "NO AI · ALWAYS WORKS OFFLINE", "AI · THROUGH NETTING CORE" | two label divs | the two label divs |
| `distill-item` | one row of the menu, enabled or not | every `menuitem` | the buttons and the "Distill selection" row |
| `distill-service` | the footer sentence "Sends to ..." | a div | the grey box |
| `ai-manual-note` | "Manual note. AI output stays here ..." | a div | the grey note |
| `ai-entry` | one entry card | a div | the card |
| `ai-entry-head` / `ai-entry-action` | the head row / the action label (bold) | a div / a `b` or span | the row / its `b` |
| `ai-entry-text` | the entry's text | a div, `white-space: pre-wrap` or `pre-line` | the body div |
| `ai-copy`, `ai-delete`, `ai-insert` | the three small buttons | buttons (`ai-insert` dashed and disabled in a manual note) | the three spans |

## Specs
| Spec | Checks |
| --- | --- |
| popover | 300 to 340 px wide, light, 1 px border, radius 6 to 10 px, a shadow |
| labels | the two exact texts, 10.5 to 11.5 px, bold, letter-spacing above 0.2 px, muted; the first above Outline, the second above Summarize |
| items | eight, in order (Outline, Collect actions, Collect highlights, Summarize, Extract actions, Condense Frag session, Suggest title and tags, Distill selection), each 90 % or more of the menu's width, 22 to 36 px high, 12.5 to 13.5 px, left aligned |
| footer | starts "Sends to Netting core", 10.5 to 11.5 px, light grey ground, radius 4 px or more, padding 6 to 10 px, under the last row, 90 % or more of the width |
| manual note | the sentence, 11.5 to 12.5 px, grey ground, radius 5 px or more, padding 8 to 12 px |
| entry card | light, 1 px border, radius 5 to 8 px, padding 9 to 12 px, as wide as the note above, 6 to 10 px between cards |
| entry head | action bold, head 10.5 to 11.5 px muted, one line, meta ("service · time") ends at the card's right edge |
| entry text | 12 to 13 px, line height 1.4 or more, line breaks kept |
| buttons | Copy, Delete, Insert into note/page on one row, 2 to 8 px apart, 6 to 12 px under the text, 10.5 to 11.5 px, radius 3 px or more, 1 px border; Insert dashed (manual note), the others solid |
Not compared: the prototype's Before / After switch, the sentence "local model on netting-host", the design's short times ("12:44", "Dec 10": the app's meta carries the date and the time, the file needs both; ISSUES 73), the design's per-state colours.
