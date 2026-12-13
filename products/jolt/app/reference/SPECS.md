<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Reference specs: what each needs (T1)

Written by Lydia before the app. Every spec runs on the prototype (`../../design/prototype/index.html`, never edited) and on the app (Vite preview). `fixture.ts` and `targets.ts` are Lydia's too; Hrongar adds `playwright.config.ts` (copy Collide's: projects `prototype` with `target: "prototype"`, `targetUrl: file://.../prototype/index.html`, and `app` with `targetUrl: http://localhost:4173/`; `testDir: "specs"`) and `proto-shim.js`.

## What a spec may use
`window.__jolt.state()` and the test ids below, nothing else (no prototype ids or classes).

## The fixture
For the prototype it loads `reference/proto-shim.js` with `page.addInitScript` before `goto`, so the shim must work when it runs before the DOM exists: define `window.__jolt` at once, read the DOM only inside `state()`, and add test ids when the nodes appear (MutationObserver or `DOMContentLoaded` plus re-run after each re-render; the prototype re-renders its tabs and panes). The fixture is ready when `__jolt.state` is a function and `collapse-open` and `collapse-clipboard` exist.

## Test ids both targets must have
| test id | Element | App provides | Shim adds on the prototype |
| --- | --- | --- | --- |
| `titlebar` | the title bar strip (mark, name, tabs, +) | yes | `.tbar` |
| `jolt-mark` | the mark inside the title bar, visible | the inline `JoltMark` svg | `.tbar .appicon` (its svg or the element itself) |
| `col-open`, `col-sidebar`, `col-files`, `col-clipboard` | the four column containers, in DOM order | add next to `data-col="open"` etc. (both attributes) | `#pane`, `#side`, `#mainSec`, `#cpane` |
| `collapse-open` | the Open pane's collapse/expand button, toggling | yes (also `aria-expanded`) | `.pcol[data-col="pv"]` |
| `collapse-clipboard` | the Clipboard pane's collapse/expand button, toggling | yes (also `aria-expanded`) | `.pcol[data-col="cb"]` |

Also by role: tabs are `role="tab"` inside `titlebar`; the + button has the accessible name "New tab" (the prototype's `#newTab` has it).

## What `state()` must return on the prototype (derived from the DOM)
- `version`: 1.
- `theme`, `aura`: from the prototype's theme attributes/classes on `<html>` or `<body>`; if the prototype is Aura Lichen by default report `"aura"` / `"lichen"`. If the prototype's default is not Aura Lichen, the shim reports what the spec needs (`theme: "aura"`) only if the prototype really shows an Aura look; otherwise report a Planner question in `ISSUES.md` instead of faking it (the `default theme` spec is then expected to fail on the prototype, not be edited).
- `accent`: the computed value of the prototype's accent custom property (`--acc`) as `#RRGGBB` upper case; must be `#E25822` to pass.
- `columns.open` / `columns.clipboard`: `"collapsed"` when `#pane` / `#cpane` has class `col`, else `"expanded"`.
- `tabs`: one entry per `#ftabs [role=tab]`: `{ id: data-t index, title: the tab's visible name, path: its title attribute }`.
- `activeTab`: the index of the tab with `aria-selected="true"`.
- Widths the specs check (both targets): collapsed strip 44 px (`.pane.col{width:44px}` in the prototype).

## Specs
| Spec | Checks | Needs |
| --- | --- | --- |
| `specs/t1-frame.spec.ts` columns order | the four `col-*` ids list open, sidebar, files, clipboard and sit left to right, each visible | `col-*` ids |
| both panes start expanded | `state().columns` is expanded/expanded | `columns` |
| Open collapses/expands | click `collapse-open`: `columns.open` flips, the pane is a 44 px strip, Clipboard keeps its width; click again restores | `collapse-open`, `col-open`, `columns` |
| Clipboard collapses/expands | same for `collapse-clipboard`; restores to the original width | `collapse-clipboard`, `col-clipboard`, `columns` |
| both collapsed | any order; column order unchanged | both buttons |
| title bar | `titlebar` shows `jolt-mark`, text "Jolt", at least one `role=tab` (count equals `state().tabs.length`, `activeTab` is a valid index) and a "New tab" button | `titlebar`, `jolt-mark`, `tabs`, `activeTab` |
| default theme | `theme === "aura"`, accent `#E25822` (the prototype's `lichen` ground is not checked here: the app spec checks it) | `theme`, `accent` |

Note: the prototype has three tabs by default, the app one (T1); the spec only needs at least one. The prototype's viewport must be at least 1100 px wide (its Clipboard hides below that); the harness default 1440 x 860 is fine.

## T3 additions (Lydia)

`specs/t3-explorer.spec.ts` (+ `t3-helpers.ts`) runs on both targets. Its test ids, roles, names and the new `state()` fields (`activePath`, `selection`, `view`, `frequent`, `history`) are listed in `../test/T3-CONTRACT.md` sections 1 and 2; `../test/T3-proto-shim-additions.js.txt` is the shim code that gives the prototype the same ids and fields (derived from its DOM at runtime). Known prototype failure besides ISSUES 5: ISSUES 13 (pinned marker in History).

## T6 additions (Lydia)

`specs/t6-clipboard.spec.ts` (+ `t6-helpers.ts`) runs on both targets. Its test ids, roles and names and `state().clips` are in `../test/T6-CONTRACT.md` sections 1, 2 and 6; `../test/T6-proto-shim-additions.js.txt` is the shim code that gives the prototype the same ids and field (merge it into `proto-shim.js`; with it all 8 tests pass on the prototype). The app project starts its own fake core and Agent per test (the shared fakes of `global-setup.ts` cannot be seeded with clips from a spec).

## T8 additions (Lydia)

`specs/t8-picker.spec.ts` (+ `t8-helpers.ts`) runs on both targets. The prototype opens at `#picker` (Frag); the app opens `?agent=…&picker=<id>` after a pick request made through the fake Agent in live mode. Test ids: `../test/T8-CONTRACT.md` section 4. `proto-shim-t8.js` gives the prototype its `picker-*` ids (loaded by `t8-helpers.ts` for the prototype only; `proto-shim.js` is unchanged).

## T4 additions (Lydia)

`specs/t4-devices.spec.ts` (+ `t4-helpers.ts`, `t4-control.ts`, `targets-t4.ts`) runs on both targets: This PC and Other devices sections, `<pc>:/…` paths with the suffix "this PC", device rows and an offline device, Share to Netting. Test ids and roles: `../test/T4-CONTRACT.md` section 1; `../test/T4-proto-shim-additions.js.txt` is the shim code for the prototype (merge it into `proto-shim.js`; with it all 7 tests pass on the prototype). The app project makes `pc-3` offline through the control server on :17822 (`global-setup.ts`).
