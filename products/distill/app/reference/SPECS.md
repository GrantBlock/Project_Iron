<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Reference specs: what each needs (T1)

Written by Lydia before the app. Every spec runs on the design screen (`products/netting/desktop/apps/distill/Main.dc.html`, never edited) and on the app (Vite preview). `fixture.ts`, `targets.ts` and `specs/t1-frame.spec.ts` are Lydia's; Hrongar adds `playwright.config.ts`, `proto-shim.js` and `HOOK.md`.

## How the design renders (checked 2026-12-13)
- Over `file://` the design's `<dc-import>` pieces (LeftNav, TabBar, RightPanel, StatusBar) all fail ("Failed to fetch") and only the editor body renders. The page must be served over http from the folder `products/netting/desktop` (it holds `os/dc-runtime.js` and `apps/distill/`): `targetUrl` = `http://localhost:${DESIGN_PORT}${DESIGN_PATH}` (`targets.ts`; any static server, for example `python3 -m http.server` or a 15-line node server in the config's `webServer`). Served so, it renders inline in one document (no iframes): LeftNav 280 px (279 + 1 px border), the centre, RightPanel 300 px at x=1140, at a 1440 x 900 page.
- It is a populated screen (Work vault notes, Conveyor retrofit note, a Synced pill), not the empty frame. Specs here use only what both targets share; empty-state texts, the "No Netting host" pill and the tab strip being empty are the app's own e2e (`e2e/t1-shell.spec.ts`), not design specs.
- The design has no behaviour for its collapse buttons (`aria-label="Collapse sidebar"` in LeftNav, `"Collapse panel"` in RightPanel). The shim must therefore wire them: on click, toggle the column between its design width and a strip of at most 60 px and switch what `state().columns` reports. This is shim behaviour, not an edit of the design; record it in `ISSUES.md` as a design-vs-spec difference (a Planner row), never skip the spec.
- The mark in the design is a CSS mask `div.dmark` (22 px), not an inline svg. The reference spec only checks the `distill-mark` test id is visible with a size; the svg and `currentColor` checks are the app's e2e and Vitest.
- The design's accent is hard-coded `#5C7474` in inline styles, with no custom property. The shim reports `accent` from the computed background colour of its "New page" button.

## What a spec may use
`window.__distill.state()` and the test ids below, nothing else (no design ids or classes).

## The fixture
For the design it loads `reference/proto-shim.js` with `page.addInitScript` before `goto`, so the shim must work when it runs before the DOM exists: define `window.__distill` at once, read the DOM only inside `state()`, and add test ids once the imports have rendered (MutationObserver; the design re-renders on state changes). The fixture is ready when `__distill.state` is a function and the ids `col-left`, `col-view`, `col-right`, `collapse-left`, `collapse-right`, `app-header` and `distill-mark` exist.

## Test ids both targets must have
| test id | Element | App provides | Shim adds on the design |
| --- | --- | --- | --- |
| `col-left`, `col-view`, `col-right` | the three column containers, in DOM order | next to `data-col="left"` etc. (both attributes) | LeftNav root (280 px), the centre column (header, ribbon and body), RightPanel root (300 px) |
| `collapse-left`, `collapse-right` | each sidebar's collapse/expand button, toggling | yes (also `aria-expanded`) | the `aria-label="Collapse sidebar"` and `"Collapse panel"` buttons |
| `app-header` | the strip that holds the mark and the name "Distill" | T4 (ISSUES 13, Grant 2026-12-13): the top row of the left sidebar, inside `col-left`, 280 px wide at most, no header across the window (T1 built a full-width header; the T1 header tests were changed to this) | the top row of LeftNav (mark and "Distill") |
| `distill-mark` | the mark, visible, inside `app-header` | inline `DistillMark` svg | `.dmark` |

## `state()` on the design (derived from the DOM)
- `version`: 1. `platform`: `"web"`. `theme`: `"system"`, `aura`: `"sage"` (the design is a light screen; the specs do not check them). `accent`: `#5C7474` upper case from the computed colour. `columns.left` / `columns.right`: `"collapsed"` while the shim has collapsed that column, else `"expanded"`. `tabs`: `[]` or the design's tab labels (not checked). `activeTab`: `null`. `syncState`: not checked on the design (it shows "Synced").

## Specs (`specs/t1-frame.spec.ts`)
| Spec | Checks | Needs |
| --- | --- | --- |
| columns order | the `col-*` ids list left, view, right and sit left to right, each visible | `col-*` |
| sidebar widths | left 278 to 282 px, right 298 to 302 px, view over 500 px | `col-*` |
| both start expanded | `state().columns` is expanded/expanded | `columns` |
| left collapses/expands | click `collapse-left`: `columns.left` flips, width at most 60 px, right keeps its width; click again restores the width | `collapse-left` |
| right collapses/expands | same for `collapse-right` | `collapse-right` |
| both collapsed | any order; column order unchanged | both buttons |
| header | `app-header` visible with `distill-mark` (over 8 px) and the text "Distill" | `app-header`, `distill-mark` |
| accent | `state().accent` is `#5C7474` | `accent` |
