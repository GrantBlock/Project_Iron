# `window.__shatter.state()`: the read-only test hook (version 1)

T1, written by Lydia (Tester) before the app. Used by the acceptance tests (`e2e/`, `e2e-electron/`) and the reference harness (`reference/`). Same rules as Collide's `window.__collide` (`../../collide/prototype-checks/HOOK.md`).

## Rules

- `window.__shatter` is defined once the shell is ready; tests wait for `typeof window.__shatter.state === "function"`.
- `state()` returns a **fresh plain object** on every call (JSON-safe, prototype `Object.prototype`). Changing it never changes the app, and two calls never share objects.
- Read only: there is no setter. Tests change the app through the visible UI (or, for the theme only, the documented pref below).
- Later tasks add fields and keep these; a field changes meaning only with a new `version`.

## Version 1 fields (app)

| Field | Type | T1 default | Meaning |
| --- | --- | --- | --- |
| `version` | `1` | `1` | Hook version. |
| `view` | `string` | (A) `"empty"` | What the viewing area shows; T1 has only the empty session area. |
| `tabs` | `array` | `[]` | The open session tabs (T2 defines their items). |
| `theme` | `"system" \| "light" \| "dark" \| "aura"` | `"aura"` | The theme. |
| `aura` | Aura ground (`"sage"`, …, `"lichen"`, …) | `"lichen"` | The Aura ground. |
| `sidebar` | `{ left: boolean, right: boolean }` | `{ left: true, right: true }` | Left sidebar and right sidebar (Clipboard) shown. |
| `mode` | `"host" \| "connected"` (A) | `"host"` | Settings mode: Shatter host or Connected PC (Collide's server / client renamed). |
| `port` | `number` | `3600` | The Shatter host port (D5). |

## On the design screens

`reference/screens-support.js` (the shim for the design tool's missing `support.js`) gives the screens the same hook with the fields the screens have: `{ version: 1, view, sidebar: { left, right } }`, read from the screen component's `state` (`view`, `left`, `right`; a screen without `left`/`right` reports `true`). Reference specs use only these fields.

## Selectors and prefs the tests rely on

- Inline mark: `<svg data-testid="shatter-mark" fill="currentColor" viewBox="0 0 64 64">` with the path data of `design/icons/shatter-mark.svg` (component `src/ds/ShatterMark.tsx`). No `<img>` of the mark or of the coloured icon in the app.
- Panel buttons (as on screens 1 and 1c): `Show or hide left panel` and `Show or hide clipboard`, each with `aria-pressed`; the right sidebar is `<aside aria-label="Clipboard">`; the left sidebar is a complementary landmark of its own.
- Theme pref: `localStorage["shatter.theme"]` (`system | light | dark | aura`) and `localStorage["shatter.aura"]` (an Aura ground), read on start; Settings → Appearance writes the same keys.

## Main-process test hook (Electron, tests only)

With `SHATTER_E2E=1` in the environment (set by `e2e-electron/launch.ts`; ignored by a packaged app), the main process sets `globalThis.__shatterMain`, read only through Playwright's `electronApp.evaluate`:

| Field | Type | Meaning |
| --- | --- | --- |
| `tray` | `Electron.Tray` | The app's tray icon. |
| `trayToolTip` | `string` | The text given to `tray.setToolTip` (`"Shatter"`). |
| `trayIcon` | `string` | Absolute path given to `new Tray(...)` (`electron/icons/icon.png`, or `.ico` on Windows). |
| `windowIcon` | `string` | Absolute path given to `new BrowserWindow({ icon })` (`electron/icons/icon.png`, or `.ico` on Windows). |

Electron has no getters for a tray's tooltip or a window's icon, so the main process records what it passed.
