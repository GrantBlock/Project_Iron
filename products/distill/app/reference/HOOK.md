<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Distill test hooks

Read-only hooks for the acceptance tests and the reference harness. They change nothing in the app.

## `window.__distill.state()` (page, version 1, T1)

`src/shell/refState.ts`, installed by `src/start.tsx` in every build (dev, preview, `dist-web/`, the Electron window). `window.__distill` is a frozen, non-writable object whose only own key is `state`. Each call returns a fresh plain object (its `columns` and `tabs` too); changing it never changes the app. Later tasks add fields and keep these.

| Field | Type | T1 value |
| --- | --- | --- |
| `version` | `1` | `1` |
| `platform` | `"desktop" \| "web"` | `"desktop"` when the preload bridge `window.distill` is there (Electron); `"web"` for `web.html` and for `index.html` in a plain browser |
| `theme` | `"system" \| "light" \| "dark" \| "aura"` | the saved pref `distill.theme` (localStorage), default `"system"` (A, ISSUES 5) |
| `aura` | one of the 14 Aura grounds (`src/shell/prefs.ts`) | the saved pref `distill.aura`, default `"sage"` (A, ISSUES 5) |
| `accent` | `#RRGGBB`, upper case | `"#5C7474"` (`--distill-accent` in `src/shell/shell.css`; `--accent` on `<html>` in every theme) |
| `columns` | `{ left, right }`, each `"expanded" \| "collapsed"` | both `"expanded"` at start; follows `collapse-left` / `collapse-right` (in memory only) |
| `tabs` | `unknown[]` | `[]` |
| `activeTab` | `string \| null` | `null` |
| `syncState` | `"no-host"` | `"no-host"` (T1 has no Netting connection) |

On the design screen the same fields come from `reference/proto-shim.js` (derived from its DOM; `accent` from the computed background of its "New page" button; `columns` from the shim's own collapse wiring).

## `globalThis.__distillMain` (Electron main process, T1)

`electron/main.cjs`. Exists only when the app is not packaged and `DISTILL_E2E=1` (set by `e2e-electron/launch.ts`); frozen; read with `electronApp.evaluate`.

| Key | Value |
| --- | --- |
| `windowIcon` | the absolute path given to `new BrowserWindow({ icon })`: `electron/icons/icon.png` (`icon.ico` on Windows) |

## Environment variables (main process, unpackaged only)
- `DISTILL_E2E=1`: the main-process hook above.
- `DISTILL_DEV_URL=http://localhost:1420/`: load the shell from the Vite dev server (loopback http only).
