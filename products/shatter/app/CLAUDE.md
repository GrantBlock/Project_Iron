# CLAUDE.md — Shatter app

Electron (Node main process) + React 18 + TypeScript (strict) + Vite. Package manager: pnpm. Run all commands from this folder. Scaffolded in T1 from the Collide shell (`../../collide/app`); the spec is `../SPEC.md`, the tasks `../tickets/`.

## Commands
- `pnpm install` — install deps (downloads Electron; no other system packages)
- `pnpm dev` — Vite dev server on :1420 (browser)
- `pnpm electron:dev` — Electron window on the Vite dev server (needs a display; as root on Linux add `--no-sandbox`)
- `pnpm build` — typecheck + production build to `dist/`, then `pnpm build:electron`
- `pnpm build:electron` — main-process bundle: `src/native/` → `dist-electron/native.cjs` (`electron/main.cjs` loads it)
- `pnpm lint` — ESLint (flat config, typescript-eslint)
- `pnpm test` — Vitest (jsdom), files `src/**/*.test.ts(x)`
- `pnpm e2e` — Playwright, chromium only, starts the dev server; uses `/opt/pw-browsers/chromium` if present. Do not run `playwright install` in the cloud box.
- `pnpm e2e:electron` — build + Electron e2e (`e2e-electron/`); on Linux run `xvfb-run -a pnpm e2e:electron`. `e2e-electron/launch.ts` starts the app with `SHATTER_E2E=1` (the main-process test hook `globalThis.__shatterMain`, see `reference/HOOK.md`; ignored by a packaged app) and its own user-data folder.
- `pnpm ref` — the reference harness: every spec in `reference/specs/` runs against the design screens (`../design/screens/*.dc.html`, with `reference/screens-support.js` standing in for the design tool's `support.js`) and against the app (the Vite build under `vite preview`, port 4173). `pnpm ref:screens` and `pnpm ref:app` run one side. Output in `reference-out/` (not committed).
- `pnpm dist` — build + Windows installer `release/Shatter-Setup-<version>.exe` (NSIS, per-user) and `release/Shatter-<version>-portable.exe`. `pnpm dist:offline` — the self-contained installer `Shatter-Setup-<version>-offline.exe` (T11). No update feed in Run 1 (no `build.publish`). From Linux electron-builder needs Wine for the exe's icon and version.

## Layout
- `index.html` — title Shatter, favicon `favicon.svg` (Vite's `publicDir` is `electron/icons/`)
- `src/main.tsx` — imports the design tokens read only from `../../../collide/design-system/styles.css` (SPEC.md), then `shell/aura.css` and `shell/shell.css`; applies the theme before the first paint
- `src/ds/` — design-system components copied from Collide (Icon with bundled lucide-static glyphs, Button, …) and `ShatterMark.tsx`: the plain mark `../design/icons/shatter-mark.svg` inline, `fill="currentColor"`, `data-testid="shatter-mark"` (header, left panel, empty session area, About). Never an `<img>` of the mark; never redraw or recolour it.
- `src/shell/` — the layout of design screens 1 and 1c: `Shell.tsx` (header strip with the panel buttons, mark, tabs, mode pill; left panel; viewing area; `<aside aria-label="Clipboard">`; status bar; the hook), `Sidebar.tsx` (Sessions, Appearance, Settings), `parts.tsx` (tab bar, empty session area, Settings tab: This computer, Appearance, About; toasts), `tabs.ts`, `prefs.ts` (localStorage `shatter.theme`, `shatter.aura`, `shatter.settings`; default Aura Lichen, Shatter host, port 3600), `refState.ts` (`window.__shatter.state()`, `reference/HOOK.md`), `sessions.ts` (T2: desktop bridge, localStorage `shatter.sessions`, or `?sample`), `shell.css` (app tokens per theme: Light, Dark, Aura), `aura.css` (the 14 Aura grounds)
- `electron/` — `main.cjs` (thin: window, `shatter://` protocol, tray, wiring), `preload.cjs` (`window.shatter`; a sandboxed preload can only require `electron`), `icons/` (`icon.png`, `icon.ico`, `favicon.svg`: byte-identical copies of `../design/icons/`)
- `src/native/` — main-process logic in TypeScript, unit-tested with fakes (Electron and Node modules are passed in, never imported): `shell.ts` (app name, dev URL, `shatter://` file mapping), `settings.ts` (`settings.json` in the user-data folder `%APPDATA%/Shatter/`: mode, port, host), `ipc.ts` (IPC table), `bridge.ts` (type of `window.shatter` and its channels), `tray.ts` (tray icon, tooltip Shatter); T2: `session.ts` (Session + zod, shared with the renderer), `host/storage.ts` (one folder per session in the save location, Export zip), `host/access.ts` (access password as a salted scrypt hash, `access.json`), `host/hub.ts` (change events), `host/server.ts` (HTTP + SSE, port 3600), `client/` (Connected PC client), `runtime.ts` (what main runs by the settings: host server only once a password is set; restarts the server when host.json's bind address changes); T3: `adapters/tailscale.ts` (Tailscale CLI, injected exec, `SHATTER_TAILSCALE_BIN`), `vpnWatcher.ts` (poll every 2 s, shared with the renderer), `vpn.ts` (watcher in main; host.json bind address follows the tailnet IPv4 while connected); renderer `src/shell/vpn.ts` (desktop bridge or none) and `vpnFake.ts` (dev-only `?fakeVpn=1` fake, never in a production build); T4: `clip.ts` (Clip + zod, origin labels, shared with the renderer), `safety.ts` (classify: secret-looking text flagged and masked), `host/clips.ts` (clips in `<slug>/clips/`, routes in `host/server.ts`, `clip-added` over SSE), `collide/` (`index.ts` watcher + `sendToHost`, `folders.ts` Settings → Collide folders in `collide-folders.json`, `service.ts` wiring in main; seen-index `collide-seen.json`); renderer `src/shell/clips.ts` (desktop bridge or none), `clipsFake.ts` (dev-only `?fake` door), `ClipList.tsx` (right sidebar Clipboard list)
- `e2e/`, `e2e-electron/`, `reference/` — acceptance tests and the reference harness (written by Lydia; Coders never edit them)

## Rules
- Use design-system tokens only (`var(--...)`); no hardcoded colours, fonts, spacing, radii or motion values. Never redraw the logo or the mark.
- Never edit `../../collide/` or `../design/`.
- No dependency beyond Collide's list without Planner approval in `../PLAN.md`.
- Every task ships with tests. Commit messages start with the task ID (`T2: ...`).
- Never commit secrets, `node_modules`, `dist`, `dist-electron`, `release` or `reference-out`.
- No "Collide" in user-visible strings of `src/` (outside comments and the Collide folders setting): `src/t1-package.test.ts` checks it.
