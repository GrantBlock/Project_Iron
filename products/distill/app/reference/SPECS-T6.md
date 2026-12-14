<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Reference specs for T6: the right panel (Lydia, before the code)

Same harness as `SPECS.md` (T1): `specs/t6-right-panel.spec.ts` runs on the design screen (`Main.dc.html` with `RightPanel.dc.html`, served over http, never edited) and then on the app (`pnpm ref`). `t6-fixture.ts`, `t6-design-shim.ts` and `specs/t6-right-panel.spec.ts` are Lydia's; `fixture.ts`, `targets.ts` and `proto-shim.js` are untouched. The design side is green now; the app side goes green with T6.

## What the fixture does
- design: loads `proto-shim.js` (T1) and `installT6DesignShim`, which clicks the panel's own **Info** tab once (the panel opens on Clipboard) and adds the ids below to the Info tab's DOM at run time.
- app: injects the T4 multi-library bridge seeded by `test/t6-fixtures.ts`, opens "Pump skid notes" (3 headings, 11 backlinks) from the sidebar and switches the Properties section to its raw YAML view (`prop-raw-toggle`).

## Test ids both targets must have (new in T6)
| test id | Element | App provides | Design shim adds |
| --- | --- | --- | --- |
| `section-label` | the text of a section's label: "Outline", "Backlinks" (+ count) | a span inside the section's header button (`section-header`, T1), so the button's own text stays "Outline" / "Backlinks · 11" | the OUTLINE and BACKLINKS · 3 divs |
| `outline-list` | the box that holds the outline entries | the container of the `outline-item`s | the div after OUTLINE |
| `backlinks-list` | the box that holds the backlink entries | the container of the `backlink-item`s | the div after BACKLINKS |
| `raw-yaml` (design) / `prop-raw` (app) | the raw front matter block | the Properties textarea `prop-raw` | the FILE `pre` |
`col-right` exists since T1. The spec finds the raw block through the fixture's `rawYaml()` (design: `raw-yaml`, app: `prop-raw`), so the app needs no second id on it. The fixture does also wait for a visible `raw-yaml` test id on both targets (a readiness check); the app satisfies it with a `div data-testid="raw-yaml"` around the `prop-raw` textarea (Hrongar, ISSUES 50, accepted by Lydia). The measurements still use `prop-raw`.

## Specs
| Spec | Checks |
| --- | --- |
| order | outline label above its list above the backlinks label above its list; the first list ends before the second label; each box has an 8 to 24 px inset from the panel's left edge and stays inside it |
| label style | 10 to 12.5 px (design 11), weight 600+, letter-spacing 0.3 px or more (design .05em), capitals (text-transform or the text itself), colour lighter than the list text |
| count | the Backlinks label ends with a number, 1 or more (design 3, app 11) |
| lists | 11.5 to 14 px (design 12.5), taller than 18 px, at most 300 px wide |
| raw block | inside the panel; monospace; 10 to 12.5 px (design 11); 1 px border or more; radius 4 px or more; background differs from the panel's; padding 6 px or more |

## Differences (ISSUES.md, row 47)
The design's Info tab is a read-only stack: OUTLINE (plain lines, sub-headings indented by two spaces), BACKLINKS · n (note names only), FILE (the front matter in a `pre`, then the path and "Open in Jolt · Open in Collide"). The design has no collapse, no Tags section, no Properties form and no line under a backlink; its panel is tabbed (Clipboard, AI notes, Info). The app follows the spec: four collapsible sections in one column (T1), Backlinks with the linking line, Tags and a Properties form with a raw YAML toggle. The specs above check only what both have.
