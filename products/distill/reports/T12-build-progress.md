<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T12 Handwriting (Excalidraw): build progress (Hrongar, 2026-12-15 02:36Z)

Branch `distill/T12-handwriting`. Spec: `app/test/T12-CONTRACT.md`, ISSUES 77–79; my build choices are ISSUES 80 (A).

## Done
- `src/ink/format.ts`: names, paths, embeds, read and write of the plugin's `.excalidraw.md` (plain and lz-string compressed).
- `platform.ink.status()` (desktop and web); Electron preload exposes `ink: { version: 1 }`.
- The `Draw with pen` button is enabled only when the bridge declares ink and the note has a file. Otherwise it is disabled and its title gives the reason.
- On a click the empty drawing is created first, then `![[ink-<ULID>.excalidraw.md]]` is inserted at the cursor, then the modal `ink-dialog` opens. It holds Distill's own tool bar (Select, Type, Pen, Highlighter, Eraser, Lasso, Shapes, four inks), `ink-status` and Done.
- Excalidraw is loaded lazily. It starts loading when the pointer comes to the pen.
- Saving: autosave 600 ms after a change, and again on Done or Escape. A drawing opened and closed with no change is never written. Elements the user did not touch are written back byte for byte, and ids are kept.
- An SVG preview `<name without .md>.svg` is written beside the drawing. The note shows it inline as `ink-preview` (a click reopens the canvas), or `ink-error` / `ink-missing` instead.
- Pen pressure is kept and palm rejection works. `state().ink` is filled, and `reference/HOOK.md` and `app/CLAUDE.md` are updated.
- No CDN: the fonts are served from the app, Excalidraw's CDN fallback is rewritten at build time, and `distill://` is `corsEnabled`.

## Suites (last runs)
- Vitest: 68 files, 1256 tests passed (t12-format 16, t12-platform 3).
- Lint: clean. Build and build:web: OK.
- Browser e2e (`--trace off`): 430 of 430 passed (T12 19 of 19). T12, T5 and T9 were rerun after the last code change: 121 passed.
- Electron e2e: 97 of 98 on the full run. The one failure was T7 r2 "5,000-note start-up responsive": a 386 ms keypress gap, because I preloaded Excalidraw at start-up. That is fixed in 0d87d00d. After the fix T7 r2 plus T12 Electron passed 6 of 6; the full Electron suite was not run again.
- ref: 79 passed on the design and 79 on the app.

## Left
- One full `xvfb-run -a pnpm e2e:electron` run after 0d87d00d (only T7 r2 and T12 were rerun).
- Real pen and iPad check, and Obsidian opening the files (Grant).
- The Settings pen defaults (default tool, pressure) are not wired: the canvas opens on Pen, Black (A).

## Red tests
None known.

## Tests I believe are wrong
None.

## Note
Commit 9e5d571c went in with one lint error (a literal BOM in a regex): the lint exit code was hidden by a pipe. It was fixed in the next commit, de61f2b5.

## Review r1 (2026-12-15 04:00Z)
- Every review r1 must-fix and should-fix 1 to 4 is done; should-fix 5 (the CJK font) is left for Grant. No test was edited.
- Suites, run one at a time: Vitest 1270/1270 (69 files), lint clean, build and build:web OK, browser e2e 436/436, Electron e2e 98/98, ref 79 + 79.
- Caps (A) [placeholder]: see ISSUES 82. The decompressed cap is 2 MiB because the Vitest bomb test must build cap + 1 within its 5 s timeout.

## Review r2 (2026-12-15 04:27Z)
- Must-fix 1: the `src/ink/lzBounded.ts` header now has the MIT notice in full and SPDX `AGPL-3.0-only AND MIT`.
- Must-fix 2: a file with no `## Text Elements` list before its drawing gets one inserted. A file with no Drawing block Distill can find is refused: nothing is written and `ink-status` gives the reason. ISSUES 82 has the details (A).
- `INK_MAX_JSON_CHARS` is now 32 MiB (A) [placeholder].
- Suites, one at a time: Vitest 1282/1282 (69 files), lint clean, build and build:web OK, browser e2e 436/436, Electron e2e 98/98, ref 79 + 79.
