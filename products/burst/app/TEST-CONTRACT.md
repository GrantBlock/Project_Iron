<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B01 test contract (Lydia)

Tests: `e2e/b01-shell.spec.ts`, `e2e-electron/b01-electron.spec.ts`, `src/b01-package.test.ts`. The Coder builds to these names.

## Test ids
| id | element |
| --- | --- |
| `burst-mark` | the inline `<svg>` mark (`fill="currentColor"` on it or a child), never an `<img>` |
| `view-day`, `view-week`, `view-month` | view switch buttons |
| `scope-local`, `scope-shared` | Local / Shared switch buttons |
| `collapse-left`, `collapse-right` | sidebar toggles; stay in the DOM when collapsed; `aria-expanded` "true"/"false"; clicking toggles |

## Columns
`[data-col="left"]`, `[data-col="view"]`, `[data-col="right"]`, in that DOM and screen order.

## Hook `window.__burst.state()`
Fresh plain object per call (including `columns`): `{ version: 1, app: "Burst", accent, theme, view, lanes, scope, columns: { left, right } }`.
Defaults: `view "week"`, `scope "shared"`, columns both `"expanded"`, `accent "#8F8793"` (case-insensitive). Values: view `day|week|month`, scope `local|shared`, columns `expanded|collapsed`.

## CSS
`--accent` on `:root` computes to `#8F8793`.

## Electron
- Launched with `args: [".", "--no-sandbox"]`, `cwd` = app folder, env `BURST_E2E=1`, `XDG_CONFIG_HOME` temp (APPDATA / HOME elsewhere). `BURST_DEV_URL` is removed.
- `app.getName()` "Burst"; one window titled "Burst" (also `<title>`); userData = `<config home>/Burst`.
- `window.burst` is an object, `window.collide` is undefined, `window.__burst.state` exists.
- `BURST_E2E=1` needs no main-process hook for B01.

## Env vars
`BURST_E2E` (test mode), `BURST_DEV_URL` (dev server; scrubbed by tests). Browser e2e uses `baseURL` of the Vite dev server (config by the Coder).

## Unit
`package.json`: `productName "Burst"`, `build.appId "com.blockconcepts.burst"`. Icons byte-identical in `electron/icons/` (`icon.png`, `icon.ico`, `favicon.svg`). No "Collide" (any case, comments excluded) in non-test files of `src/` (.ts/.tsx/.css/.html). SPDX `AGPL-3.0-only` in the first 3 lines of every .ts/.tsx/.cjs/.js under `src/` and `electron/`.
