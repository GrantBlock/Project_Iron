<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T1 contract: what the tests need (Lydia, Team A)

Written before the app, for Hrongar. Every item below is checked by a test; build to this list. The ticket (`../../tickets/T1.md`) is the source; where it is silent the choice is marked (A) and is the smallest one that fits Collide's/Jolt's pattern. Nothing here changes a decision; if you think an (A) is wrong, put a row in `ISSUES.md`, do not edit the test.

Paths are relative to `products/distill/app/`.

## Files the tests expect you to add (not written by Lydia)
`package.json`, `vite.config.ts` (second entry `web.html`), `vitest.config.ts`, `playwright.config.ts` (`pnpm e2e`: Vite dev server, `baseURL http://localhost:1420`, chromium, `testDir: e2e`), `playwright.electron.config.ts` (`testDir: e2e-electron`), `reference/playwright.config.ts` (projects `design` and `app`, `testDir: specs`), `reference/proto-shim.js`, `reference/HOOK.md`, `index.html`, `web.html`, `electron/main.*`, `electron/preload.*`, `electron/icons/{icon.png,icon.ico,favicon.svg}`, `src/ds/DistillMark.tsx`, `src/platform/{types,desktop,web}.ts`, `src/web/main.tsx`, `CLAUDE.md`. `pnpm build:web` writes `dist-web/`.

## Tests written (all under `app/`)
| File | What it runs against | Tests |
| --- | --- | --- |
| `src/t1-package.test.ts` | files only (`pnpm test`) | package name/productName/version/appId; win icon; no publish/updater; installer names; icon byte copies; index.html favicon and title; `DistillMark` source; no "Collide" in `src/`; SPDX headers |
| `src/platform/t1-platform.test.ts` | `src/platform/web.ts` in node (`pnpm test`) | `web.info()`; fresh object; other members throw "not available on web"; web.ts imports nothing Electron; `desktop.ts` and `types.ts` exist |
| `e2e/t1-shell.spec.ts` | Vite dev server, chromium (`pnpm e2e`) | 19 tests, desktop 1440 x 900 and phone 400 x 800 (list below) |
| `e2e/t1-web-build.spec.ts` | runs `pnpm build:web`, serves `dist-web/` statically (`pnpm e2e`) | built page exists; frame and `platform "web"`; sidebars collapse |
| `e2e-electron/t1-electron.spec.ts` + `launch.ts` | Electron (`xvfb-run -a pnpm e2e:electron`) | title and app name; `platform "desktop"`; user-data folder `Distill`; window icon; main hook only with `DISTILL_E2E=1`; none without it |
| `reference/specs/t1-frame.spec.ts` + `fixture.ts`, `targets.ts`, `SPECS.md` | design screen, then app (`pnpm ref`) | columns order and widths; collapse/expand both; both collapsed; header mark and name; accent |

## package.json (`src/t1-package.test.ts`)
- `name: "distill"`, `productName: "Distill"`, `version: "0.1.0"`, `build.appId: "com.blockconcepts.distill"`, `build.productName: "Distill"`, `build.win.icon: "electron/icons/icon.ico"`.
- No `build.publish`, no `build.win.publish`; the text of `package.json` never contains `r2.dev`, `electron-updater` or "collide" (any case). Tokens come in through the Vite alias in `vite.config.ts`, not through a dependency named Collide.
- `build.nsis` and/or `build.nsisWeb`: the `artifactName`s together include exactly `Distill-Setup-${version}.exe` and `Distill-Setup-${version}-offline.exe`. If present, `shortcutName` and `uninstallDisplayName` are `Distill` and `installerIcon` is `electron/icons/icon.ico`.
- Scripts the ticket names: `build`, `build:web`, `test`, `lint`, `e2e`, `e2e:electron`, `ref` (not asserted by a test; the acceptance run uses them).

## Icons and index.html
- `electron/icons/icon.png` = `design/app-icons/Distill/white-on-slate/favicon-512.png`; `icon.ico` = `favicon.ico`; `favicon.svg` = `favicon.svg`; byte for byte.
- `index.html`: exactly one `<link rel="icon" ...>` whose href ends in `favicon.svg` (the dev server and preview serve it; the browser e2e downloads it and compares bytes with the slate `favicon.svg`); `<title>Distill</title>`. `web.html` has the same title and favicon (not asserted).
- `src/ds/DistillMark.tsx`: contains `<svg`, `fill="currentColor"` (or `fill={"currentColor"}`), `data-testid="distill-mark"`, every `<path d="...">` string of `black-on-transparent/distill-icon-512.svg` verbatim, no `<img`, no `#000000`/`#000`. Run-time (e2e): `viewBox="0 0 128 128"`, the `d` values equal the design file's in order, no `fill="#000000"` and no `clip-path` needed (the `clipPath` of the design file is dropped; keep only what paints), each `<path>` computed `fill` equals the svg's computed `color`.

## Strings and SPDX
- No "Collide" (any case) in any `.ts`/`.tsx` under `src/` except inside comments and the exact string `Send to Collide`; test files are exempt. This includes localStorage keys and identifiers: rename `collide.theme` etc. to `distill.theme`.
- First line of every `.ts/.tsx/.cjs/.js` file in `src/` and `electron/` (including `electron/main`, `preload`) is `// SPDX-License-Identifier: AGPL-3.0-only` (a line with `AGPL-3.0-only`). `src/` and `electron/` must each contain at least one such file.

## Hook `window.__distill.state()` (e2e, electron e2e, web-build e2e; document in `reference/HOOK.md`)
`window.__distill` is an object whose only own enumerable key is `state` (read only; no setters, no other functions). `state()` returns a new plain object on every call (own `columns` and `tabs` too; JSON round-trip equal; prototype `Object.prototype`); mutating a returned object changes nothing in the app.
```
{ version: 1, platform: "desktop" | "web", theme, aura, accent, columns: { left, right }, tabs: [], activeTab: null, syncState: "no-host" }
```
- `theme`: the pref value `"system" | "light" | "dark" | "aura"`; default `"system"` (A, Collide's default, ISSUES 5). `aura`: one of Collide's 14 grounds; default `"sage"` (A, Collide's default). `accent`: `"#5C7474"` (upper case compared; the CSS custom property `--accent` on `<html>` computes to `#5C7474` in System, Light, Dark and Aura).
- `columns.left|right`: `"expanded"` | `"collapsed"`, from the ticket; both `"expanded"` at start.
- `platform`: `"desktop"` inside Electron; `"web"` for `web.html` (dev server and built `dist-web/`); `index.html` in a plain browser may report either (the shell e2e accepts both).
- The renderer hook exists in every build (dev, preview, packaged); only the main-process hook is gated.

## Prefs (how the specs switch theme) (A)
Collide's pattern with the Distill prefix: `localStorage` keys `distill.theme` (`system|light|dark|aura`) and `distill.aura`; read on start. The tests set `distill.theme` with an init script before the app loads and expect `state().theme` to equal it. The Appearance control: a button with accessible name exactly `Appearance` (in the left sidebar's footer, as the design and Collide) opens a `role="dialog"` named `Appearance` with buttons named exactly `Light`, `Dark`, `Aura` (and System as Collide's); clicking one updates `state().theme` at once and the dialog stays open or closes (the test reopens it when closed).

## Test ids and structure (browser e2e and reference)
| Test id / selector | Element |
| --- | --- |
| `data-col="left"`, `"view"`, `"right"` plus `data-testid="col-left"`, `"col-view"`, `"col-right"` | the three columns; exactly three `[data-col]` elements in the page, in DOM and visual order left to right |
| `collapse-left`, `collapse-right` | one toggle button per sidebar, `aria-expanded="true"` while expanded, `"false"` when collapsed; inside the column it collapses (when collapsed it stays visible to expand again) |
| `app-header` | CHANGED in T4 (Grant 2026-12-13, ISSUES 13: the common design): the **top row of the left sidebar** (inside `col-left`, at `x,y <= 1`, at most 281 px wide, 32 to 64 px high): contains the mark, the text "Distill" and `collapse-left`. No header across the window. The tab strip (`role="tablist"` with no `role="tab"` children, a button named `New tab`, `data-testid="sync-pill"` with exact text `No Netting host`) heads the viewing area, right of the sidebar (`x >= 279`, at `y <= 1`; the pill at `y <= 44`); a button named `Search` is in the left sidebar |
| `distill-mark` | the inline svg; the header holds a visible one (box over 8 px); the left sidebar need not repeat it |
| `status-bar` | footer strip, bottom edge at the window bottom (900 px), over 1000 px wide, non-empty text |
| `empty-view` | in `[data-col="view"]`: the empty state, text contains `No note open · Ctrl+N` (U+00B7 middle dot) |
| `empty-local`, `empty-shared` | the empty-state lines under LOCAL and SHARED in the left sidebar; any non-empty text |
| `section-header` | on each of the right sidebar's four section headers, which are `<button>`s with `aria-expanded="false"` and accessible names in this order: `Outline`, `Backlinks`, `Tags · Properties`, `AI notes` (all and only these four carry the id) |

Left sidebar (`[data-col="left"]`): button named `Quick open`; button named `New note`, `disabled`; headings (`role=heading`) `LOCAL`, `SHARED`, `Tags`, in that vertical order; `Appearance` button.

## Sizes (A: the 44 px strip is Jolt's collapsed width; the ticket says "Collide's rules", Collide has no sidebar strip. If Grant names another width, only the number in the specs changes.)
At 1440 x 900: left 280 px, right 300 px, view 860 px (`1440 - 280 - 300`); left collapsed 44 px, right collapsed 44 px; with both collapsed view is `1440 - 88`. A collapsed sidebar is a strip; the other sidebar keeps its width. Widths compared to the pixel (`toBeCloseTo(x, 0)`).

## Electron (`xvfb-run -a pnpm e2e:electron`; `launch.ts`)
- Launched as `electron <appDir> --user-data-dir=<tmp>` (the app's `package.json` `main` points at the built main process; build first if the config needs it); `--no-sandbox` is added by the launcher as root.
- `DISTILL_E2E=1` (only the launcher sets it) and not `app.isPackaged` -> `globalThis.__distillMain = { windowIcon }` in the main process, and no other key. `windowIcon` is the absolute path passed to `new BrowserWindow({ icon })` and must be `electron/icons/icon.png` (on Windows `icon.ico` also allowed). Without the variable the global does not exist. `DISTILL_DEV_URL` loads the shell from a dev server (as Collide's dev-URL variable, renamed).
- Exactly one window titled `Distill`; document title `Distill`; `app.getName() === "Distill"`; `getPath("userData")` is `<XDG_CONFIG_HOME>/Distill` when nothing overrides it, and exists after start.
- Renderer: `window.distill` is an `object` (preload bridge), `window.collide` is `undefined`, the page URL does not start with `collide:`, `window.__distill.state().platform === "desktop"`, accent, columns, tabs, activeTab and syncState as above, and the header and mark are visible.

## Browser e2e list (`e2e/t1-shell.spec.ts`)
1. default theme `system`/`sage`, accent `#5C7474`, `--accent` computed.
2. accent `#5C7474` in light, dark, aura (pref set before load).
3. hook version 1 with all nine fields; `columns` both expanded; `tabs []`; `activeTab null`; `syncState "no-host"`; fresh plain object; mutation changes nothing.
4. hook has only the key `state`.
5. mark: inline svg, `fill="currentColor"`, viewBox `0 0 128 128`, design path data, path fills equal svg colour; no `<img>` of the mark or of any favicon/icon file.
6. mark colour equals its parent's text colour in light and dark; the two differ.
7. Appearance: Dark, Light, Aura each update `state().theme`; mark follows parent; accent unchanged.
8. column order left, view, right; each over 100 px tall and wide.
9. widths 280, 300, view 860.
10. collapse and expand both sidebars (44 px strips, `aria-expanded`, `state().columns`, view widths).
11. header content (above).
12. left sidebar content (above).
13. viewing-area empty state.
14. right sidebar four collapsed section headers.
15. status bar.
16. favicon bytes equal `white-on-slate/favicon.svg`; title `Distill`.
17. no "Collide" in visible text, `aria-label`, `title`, `alt`, `placeholder` or the document title.
18. `/web.html` (dev server): `platform "web"`, same frame, header, pill, empty state.
19. phone 400 x 800: state defaults, inline mark, no "Collide", three `[data-col]` in order (no width checks on phone).

## Reference harness (`pnpm ref`; see `reference/SPECS.md`)
- Projects `design` (`target: "design"`, `targetUrl: http://localhost:4180/apps/distill/Main.dc.html`, a static server rooted at `products/netting/desktop`, read only) and `app` (`http://localhost:4173/`, `vite preview`); viewport 1440 x 900 (the design is 1440 x 900 fixed).
- The design only renders over http (the `<dc-import>` pieces fail under `file://`). `proto-shim.js` adds the test ids in `SPECS.md`, wires the two collapse buttons (the design has no behaviour for them) and reports `state()`. Differences go in `ISSUES.md`, not in a skipped spec.
- No `test.skip`, `test.fixme` or `.only` anywhere in these files.
