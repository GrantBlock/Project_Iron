# CLAUDE.md — Frag app

Electron (Node main process) + React 18 + TypeScript (strict) + Vite. Package manager: pnpm. Run all commands from this folder. Scaffolded in T1 from the Collide shell (`../../collide/app`), the same way as Shatter's T1 (`../../shatter/tickets/T1-scaffold.md`); the brief is `../START.md`, the tasks `../tickets/`.

## Commands
- `pnpm install` — install deps (downloads Electron; no other system packages)
- `pnpm dev` — Vite dev server on :1420 (browser)
- `pnpm electron:dev` — Electron window on the Vite dev server (needs a display; as root on Linux add `--no-sandbox`)
- `pnpm build` — typecheck + production build to `dist/`, then `pnpm build:electron`
- `pnpm build:electron` — main-process bundle: `src/native/` → `dist-electron/native.cjs` (`electron/main.cjs` loads it)
- `pnpm lint` — ESLint (flat config, typescript-eslint)
- `pnpm test` — Vitest (jsdom), files `src/**/*.test.ts(x)`
- `pnpm e2e` — Playwright, chromium only, starts the dev server; uses `/opt/pw-browsers/chromium` if present. Do not run `playwright install` in the cloud box.
- `pnpm e2e:electron` — build + Electron e2e (`e2e-electron/`); on Linux run `xvfb-run -a pnpm e2e:electron`. `e2e-electron/launch.ts` starts the app with `FRAG_E2E=1` (the main-process test hook `globalThis.__fragMain`; ignored by a packaged app) and its own user-data folder.
- `pnpm dist` — build + Windows installer `release/Frag-Setup-<version>.exe` (NSIS, per-user) and `release/Frag-<version>-portable.exe`. `pnpm dist:offline` — the self-contained installer `Frag-Setup-<version>-offline.exe` (T11). No update feed in Run 1 (no `build.publish`). From Linux electron-builder needs Wine for the exe's icon and version.

## Layout
- `index.html` — title Frag, favicon `favicon.svg` (Vite's `publicDir` is `electron/icons/`)
- `src/main.tsx` — imports the design tokens read only from `../../../collide/design-system/styles.css` (SPEC.md), then `shell/aura.css` and `shell/shell.css`; applies the theme before the first paint
- `src/ds/` — design-system components copied from Collide (Icon with bundled lucide-static glyphs, Button, …) and `FragMark.tsx`: the standard Frag mark `../design/icons/frag-mark.svg` inline, `fill="currentColor"`, `data-testid="frag-mark"` (header, left panel, empty area, chat, About). Never an `<img>` of the mark; never redraw or recolour it.
- `src/shell/` — the Collide shell: `Shell.tsx` (header strip: mark, tabs, then mode pill, Appearance, Settings and the chat button on the right; no left panel (Grant 2026-12-11); viewing area; the chat as the right panel; status bar with `status-engine`, re-checked on start, on Settings save and every 60 s (T4); the hook), `parts.tsx` (tab bar, Settings tab: This computer, Appearance, About; toasts), `tabs.ts`, `prefs.ts` (localStorage `frag.theme`, `frag.aura`, `frag.settings`; default Aura Lichen, Frag host, port 3700 (START.md D15)), `refState.ts` (`window.__frag.state()`), `shell.css` (app tokens per theme: Light, Dark, Aura), `aura.css` (the 14 Aura grounds)
- `electron/` — `main.cjs` (thin: Frag's window, the circle window, `frag://` protocol, tray, wiring), `preload.cjs` (`window.frag`; a sandboxed preload can only require `electron`), `icons/` (`icon.png`, `icon.ico`, `favicon.svg`: byte-identical copies of `../design/icons/`)
- `src/native/` — main-process logic in TypeScript, unit-tested with fakes (Electron and Node modules are passed in, never imported): `shell.ts` (app name, dev URL, `frag://` file mapping), `settings.ts` (`settings.json` in the user-data folder `%APPDATA%/Frag/`: mode, port, host, nettingHost, claudePath), `ipc.ts` (IPC table), `bridge.ts` (type of `window.frag` and its channels), `tray.ts` (tray icon, tooltip Frag), `snap.ts` (Take shot: the circle window's options and the shot: minimize Frag if open, hide the circle if shown, capture the screen with desktopCapturer, save to `<user data>/Local/captures/`), `engine.ts` (T4, the Engine adapter: `status()` Netting core (`GET <nettingHost>/v1/health`, 2 s) then the Claude Code CLI (`FRAG_CLAUDE_BIN` unpackaged only, else Settings `claudePath`, else `claude` on PATH; signed in = `auth status` exit 0), else off; `ask()` Draft `POST /v1/ai/run` stream or `claude -p --output-format json --allowedTools Read --disallowedTools Bash Edit Write …` with the prompt on stdin, cwd the captures folder, images only regular files inside it after realpath, 60 s timeout then SIGTERM/SIGKILL (Windows: taskkill /T); a recent status (< 60 s) is reused by ask; `windowsSpawnPlan` (claude.cmd via cmd.exe, ISSUES 4); answers `{ answer, seen, assumed }`; plain-language errors. main.cjs passes fetch, a `child_process.spawn` wrapper, `app.isPackaged`; an e2e launch without `FRAG_CLAUDE_BIN` gets a missing program so tests never run a real `claude`)
- `src/chat/` — the Frag chat in the right panel: `chat.ts` (messages, the engine seam; `placeholderEngine` for tests only: the shell passes `window.frag.engine.ask`), `ChatPanel.tsx` (header with Collapse, history newest at the bottom, message box fixed at the bottom with "Frag sees: …"; every question carries the item shown in the viewing area; Enter sends, Shift+Enter new line; `aiOff`: no Send and the AI-off reason (T4); `ChatBubble`: the circle inside the page, browser only)
- `src/session/` — sessions (Grant 2026-12-11): `session.ts` (a session: its shots and photos, the one shown; the header tabs are sessions: + starts one, closing ends it; in memory (A)), `SessionView.tsx` (the viewing area of the session in front: Take shot, Add photo; the shown item; the strip, newest first). The shell keeps one ChatPanel per session mounted (hidden when not in front or collapsed), so no conversation is lost
- `src/overlay/Overlay.tsx` — the Frag circle's page: the app loaded with `#overlay` in its own always-on-top window (`electron/main.cjs`), shown only while Frag is minimized; one button that calls `window.frag.snap.take()`
- `e2e/`, `e2e-electron/` — acceptance tests (written by Lydia; Coders never edit them). No reference harness yet: Frag has no design screens (A).

## Rules
- Use design-system tokens only (`var(--...)`); no hardcoded colours, fonts, spacing, radii or motion values. Never redraw the logo or the mark.
- Never edit `../../collide/`, `../../shatter/` or `../design/`.
- No dependency beyond Collide's list without Planner approval in `../PLAN.md`.
- Every task ships with tests. Commit messages start with the task ID (`T2: ...`).
- Never commit secrets, `node_modules`, `dist`, `dist-electron`, `release` or `reference-out`.
- No "Collide" in user-visible strings of `src/` (outside comments and the Collide folders setting): `src/t1-package.test.ts` checks it.
