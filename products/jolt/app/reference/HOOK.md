<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Jolt test hooks

Read-only hooks for the acceptance tests and the reference harness. They change nothing in the app.

## `window.__jolt.state()` (page, version 1, T1)

`src/shell/refState.ts`, installed by `src/shell/Shell.tsx` in the browser build and in the Electron window. Each call returns a fresh plain object (changing it never changes the app). The hook object itself is frozen. Later tasks add fields and keep these.

| Field | Type | T1 value |
| --- | --- | --- |
| `version` | `1` | `1` |
| `theme` | `"system" \| "light" \| "dark" \| "aura"` | the saved pref `jolt.theme`, default `"aura"` |
| `aura` | one of the 14 Aura grounds (`src/shell/prefs.ts`) | the saved pref `jolt.aura`, default `"lichen"` |
| `accent` | `#RRGGBB`, upper case | the computed `--jolt-accent` on `<html>` (`#E25822`, `src/shell/shell.css`) |
| `columns` | `{ open, clipboard }`, each `"expanded" \| "collapsed"` | both `"expanded"` |
| `tabs` | `[{ id, title, path }]` | `[{ id: "tab-1", title: "Shared", path: "netting://shared/" }]` |
| `activeTab` | number: the index in `tabs` of the tab in front | `0` |

On the prototype the same fields come from `reference/proto-shim.js`, which reads the prototype's DOM (`SPECS.md`). The prototype has no Aura grounds: there `theme` is its `data-theme` (`"system"` when unset) and `aura` is `""` (ISSUES 5).

## Prefs (localStorage)

`jolt.theme` (`system | light | dark | aura`) and `jolt.aura` (a ground). The shell reads them on start; Appearance (title bar, a button named "Appearance" opening the dialog "Appearance": System, Light, Dark, Aura and the ground swatches) writes them. A bad value is the default.

## `globalThis.__joltMain` (Electron main process, T1)

Only when the app is not packaged and was started with `JOLT_E2E=1` (`e2e-electron/launch.ts`; `testHookEnabled` in `src/native/shell.ts`). Read through `electronApp.evaluate`. Frozen.

| Field | What |
| --- | --- |
| `tray` | the app's `Tray` |
| `trayToolTip` | the text given to `tray.setToolTip` (`"Jolt"`) |
| `trayIcon` | the absolute path given to `new Tray(...)` (`electron/icons/icon.png`; `icon.ico` on Windows) |
| `windowIcon` | the absolute path given to `new BrowserWindow({ icon })` (`electron/icons/icon.png`) |

## `JOLT_DEV_URL`

Unpackaged only: the main window loads this address (plain `http` on `localhost` or `127.0.0.1`) instead of `jolt://app/`. `pnpm electron:dev` sets it.
