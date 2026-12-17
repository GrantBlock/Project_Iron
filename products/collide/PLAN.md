# Collide — Run 1 Plan (Planner)

2026-11-14 · Planner (Opus). Follows `SPEC.md` → "Tonight's run — Planner brief". Anything not in the spec is marked `Draft (not yet approved by Grant):` or (A).

## Order

T01 → T02 → T03 → T04 → T05 → T06 → T07 (Phase 1, must) → T08 → T09 → T10 → T11 (Phase 2, stretch) → T12.
T02 and T03 are independent after T01, but run one at a time (one Coder at a time).

## Layout

- (A) App lives in `products/collide/app/` (Vite + React + TS frontend, `src-tauri/` Rust). pnpm commands run from that folder.
- (A) Tickets: `products/collide/tickets/Txx.md`. Tester reports: `products/collide/reports/Txx.md`.
- (A) Design system is consumed from `../design-system/` (tokens via `styles.css`; components ported to TSX in `app/src/ds/` where the run needs them, values unchanged).

## Dependencies approved by the Planner

Beyond the Tech stack table and test tooling:
- `zod` — named by T02 on the task board.
- `@tauri-apps/plugin-fs`, `@tauri-apps/plugin-dialog` (+ Rust crates) — T06 "via Tauri fs" needs them.
- `@tauri-apps/plugin-global-shortcut` (+ Rust crate) — T11 global hotkey.
- ESLint + typescript-eslint, `@vitejs/plugin-react`, `jsdom`/`@testing-library/react` — T01 tooling.
- `konva`, `react-konva`, `xcap`, `image` — in the Tech stack table.
- `@tauri-apps/api`, `@types/node`, `@types/react`, `@types/react-dom`, `@eslint/js`; TypeScript pinned 5.x (typescript-eslint does not support TS 7) — T01 tooling, approved 2026-11-14.
- `lucide-static@0.460.0` — bundled locally so icons work offline (SPEC success criterion); replaces the design system's CDN load. Approved 2026-11-14 (T03).
- `xcap` 0.9, `image` 0.25 (png only) — Tech stack table; `base64`, `serde` as direct Rust deps (already transitive via Tauri). Approved 2026-11-14 (T08). Linux build needs extra -dev packages (listed in `app/CLAUDE.md`).
- `markdown-it` 14 — RUN3 T34 Markdown rendering (types: a local declaration, `app/src/types/markdown-it.d.ts`, no `@types` package); `fflate` approved for zip read/write if needed. Approved by the Planner for the Collide run (T34 brief, 2026-11-17).
- `pdfjs-dist` 4.10.38 (pinned: the last 4.x, for Electron 33's Chromium; worker bundled by Vite, no CDN) and `pdf-lib` 1.17 — RUN3 T38 PDF open/draw and Export. Approved by Grant (T38 scope, 2026-11-15; named in the T38 brief).
- CodeMirror 6, exact pins: `@codemirror/state` 6.7.6, `@codemirror/view` 6.43.15, `@codemirror/commands` 6.11.1, `@codemirror/lang-markdown` 6.5.2, `@codemirror/language` 6.13.1 (MIT; only their own transitive deps: `@lezer/*`, `style-mod`, `w3c-keyname`, `crelt`, `@marijn/find-cluster-break`, and through `lang-markdown` `@codemirror/autocomplete`, `lang-html`, `lang-css`, `lang-javascript`, `lint`, `streamparser`, all MIT) — T49 the one live Markdown editor (replaces the Edit textarea; `markdown-it` stays for Copy/Export). Approved by Grant 2026-11-20 (ticket T49).
- `electron-updater` 6.8.11 — updates from Collide's release folder on Cloudflare R2 (generic provider); bundled into `dist-electron/updater.cjs`, loaded only by the installed app. Approved by Grant (web installer and updates on Cloudflare, 2026-11-17).
- `tesseract.js` (Apache-2.0), pinned to an exact version at install, with the English language data bundled in the app (works offline, no CDN; worker bundled by Vite) — OCR for Copy on scanned PDF pages (improvement plan I-05). Approved by Grant 2026-12-17.
- Fonts: Geist via Google Fonts link, as the design system's `tokens/fonts.css` does (⚠ substitute, per readme).

## Usage budget

- (A) `/status` is an interactive command; a cloud session cannot read the Pro usage meter from inside (the dev plan already flags this). The run instead: one task at a time, WIP committed to the task branch before each next step, `HANDOFF.md` kept current, and stops at the first usage warning or rate-limit error.

## Scope changes

- 2026-11-14: order change only — T07 (export) runs before T06 (save/open) so T06 writes `export.png` with the real `flatten()` instead of a stub. Both depend only on T04.
- 2026-11-19: Run 4 (`RUN4.md`) is Grant's improvements from testing, on `collide/run-4`. It adds no dependency. Order: T41, T42, T43 (must), T44 to T46 if usage remains, T47 last. Any new dependency still needs a row in this file first.
- 2026-11-20: Dependency approved by Grant for T49: CodeMirror 6 (`@codemirror/state`, `view`, `commands`, `lang-markdown`, `language`; MIT), pinned exact versions. Replaces the Markdown Edit textarea.
- 2026-12-17: Dependency approved by Grant for I-05: `tesseract.js`, OCR of scanned PDF pages for Copy, run with click, pause, click (first click starts it with progress and Cancel; the second click copies).
