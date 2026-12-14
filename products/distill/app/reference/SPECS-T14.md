<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Reference specs for T14: what they need (Lydia)

`reference/specs/t14-status-bar.spec.ts` runs on the design first (`pnpm ref:design`), then on the app (`pnpm ref:app`), as T1 to T8. The design is never edited; `reference/t14-design-shim.ts` adds the two test ids below to its DOM at run time. Contract: `test/T14-CONTRACT.md`.

## Screens
| Target | Status bar | Sync pill |
| --- | --- | --- |
| design | `StatusBar.dc.html` served beside `Main.dc.html` (1160 x 26 px, "SHARED · 412 words · DOCUMENT · UTF-8 · .md · … · 100%") | `TabBar.dc.html` (1160 x 40 px, pill "Synced") |
| app | the T5 fake bridge (Local library "Plant Notes"), "Conveyor retrofit" open | the T4 fake bridge with a Shared library and the T8 sync fake online ("Synced") |

## Test ids both targets must have
| test id | Element | App provides | Shim adds on the design |
| --- | --- | --- | --- |
| `status-bar` | the bar (a flex row); its direct children are the items | the footer (T1) | the row that holds "UTF-8 · .md" |
| `statusbar-words` | the word count item (app only; the spec waits for it on the app) | T14 | n/a |
| `sync-pill` | the pill | T1 | the div with the dot and the text "Synced" |
| `sync-pill-dot` | the dot, the pill's first child | T14: a 7 px round span in the pill | the pill's span |

## What the status bar must look like (design values; ranges in the spec)
Height 26 (24 to 28), 1 px top border, flex row, width over 1000. Font 500 11px mono (JetBrains Mono), letter spacing .03em (0.2 to 0.5 px). 12 px padding at both ends, items vertically centred. Item 1 is the scope badge: SHARED or LOCAL in capitals, weight 600, a colour of its own (the design's #3F5858). Items are 16 px apart (the design's gap) and the word count is among the first four. A spacer: the widest gap between two items is over 100 px. Text and ground differ in lightness by 0.4 or more.
The app currently has a 28 px bar in the UI font at 12 px, gap 12 px; the ticket's "status bar (design)" asks for the design's values. Items the design has and the ticket does not (view, "UTF-8 · .md", the PROTOTYPE badge, "AI · Netting core", pc-1, 100%) are not required; the app's right-hand cluster is its own (`Distill <version>` today).

## What the pill must look like (design `TabBar.dc.html`)
Rounded 12, font 12px 600, padding 4px 10px (20 to 28 px high), a 7 px round dot in the accent (#5C7474) 6 px before the text, a light ground with dark text for Synced, at the right end of its row and centred on it. The text is a text node of the pill itself (so the dot is a child element, the words are not wrapped). The Conflict look (light red ground, dark red text) stays as T8's reference spec has it.
