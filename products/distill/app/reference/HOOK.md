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
| `tabs` | `{ id, path, title, dirty, view }[]` | `[]` at start. T5: one entry per open tab, in tab order. `id` opaque, unique among open tabs; `path` library-relative with `/`, `null` until the note is first saved; `title` the note's title (T2 `titleOf`, "Untitled" for an empty new note); `dirty` from the first change until its save has landed; `view` `"live"` or `"source"` (per tab). Read live from the editor's workspace (`src/editor/workspace.ts`), so a keystroke's `dirty` is there before React re-renders |
| `activeTab` | `string \| null` | `null`; T5: the `id` of the active tab, `null` when none is open |
| `lastSavedAt` | `string \| null` | T5: ISO 8601 UTC of the last successful save of any note this session; `null` before the first |
| `syncState` | `"no-host"` | `"no-host"` (T1 has no Netting connection) |
| `libraries` | `{ id, name, scope, isObsidianVault, reachable }[]` | T3: the libraries in `<userData>/libraries.json` |

On the design screen the same fields come from `reference/proto-shim.js` (derived from its DOM; `accent` from the computed background of its "New page" button; `columns` from the shim's own collapse wiring).

## `globalThis.__distillMain` (Electron main process, T1)

`electron/main.cjs`. Exists only when the app is not packaged and `DISTILL_E2E=1` (set by `e2e-electron/launch.ts`); frozen; read with `electronApp.evaluate`.

| Key | Value |
| --- | --- |
| `windowIcon` | the absolute path given to `new BrowserWindow({ icon })`: `electron/icons/icon.png` (`icon.ico` on Windows) |

## The `window.distill` bridge (T5)

`electron/preload.cjs` exposes `info`, `libraries`, `store.{list, read, create, write, rename}` and `watch` (test/T5-CONTRACT.md, "The bridge"). The main process handles them in `src/native/ipc.ts` over the T3 Local store, bundled to `dist-electron/native.cjs` by `pnpm build` (`vite.electron.config.ts`); every handler refuses a caller whose `event.senderFrame` URL is not the app's own page. The browser e2e and `pnpm ref` inject an in-memory bridge of the same shape (`test/t5-fake-bridge.ts`) before the app starts; `src/main.tsx` then runs the desktop platform over it.

## Environment variables (main process, unpackaged only)
- `DISTILL_E2E=1`: the main-process hook above.
- `DISTILL_DEV_URL=http://localhost:1420/`: load the shell from the Vite dev server (loopback http only).
