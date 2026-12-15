<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T12 contract: what the tests need (Lydia, Team A)

Written before the code, for the Coder. The ticket (`../../tickets/T12.md`), `../../SPEC.md` ("Handwriting", O8, O15, the attachments rule, "Tech stack: Ink") and `../../PLAN.md` line 24 (the dependencies `@excalidraw/excalidraw` and `lz-string` are named there) are the sources, with the design screen `Canvas.dc.html` (its Draw ribbon only; ISSUES 4) in `products/netting/desktop/apps/distill/`. Where they are silent the choice is marked **(A)**, the smallest that fits. If an (A) looks wrong, put a row in `ISSUES.md`; do not edit the tests. Paths are relative to `products/distill/app/`. Invented names only. Grant's 2026-12-13 decisions apply (no backwards compatibility, no symlinks, (A) defaults; YAML repair stays Draft).

## Dependencies (A)
`@excalidraw/excalidraw` (a version that has the lasso tool, A; pinned exactly, React 18) and `lz-string` (1.5.0, pinned exactly), both named in PLAN.md and SPEC. **The Coder adds them** (`pnpm add --save-exact`); the tests do not import either. **No download at runtime:** Excalidraw's fonts and assets are served from the app (`window.EXCALIDRAW_ASSET_PATH` pointing into `dist/`), the bundle is loaded lazily when the first canvas opens; a test (`e2e` and Electron "no request leaves the app") fails on any request to a host that is not localhost or Google Fonts (T15 self-hosts those later, ISSUES 36).

## Tests
| File | Runs | Covers |
| --- | --- | --- |
| `test/t12-format.test.ts` | `pnpm test` | pure helpers `src/ink/format.ts`: names, paths, embeds, reading and writing the plugin's file (plain and compressed) |
| `test/t12-platform.test.ts` | `pnpm test` | `platform.ink.status()` over the bridge member `ink` |
| `e2e/t12-ink.spec.ts` | `pnpm e2e` | every acceptance bullet in the browser: the pen button, drawing, saving, reopening, the tools, pressure and palm rejection, the plugin's files, no network |
| `e2e-electron/t12-ink.spec.ts` | `xvfb-run -a pnpm e2e:electron` | the real app on a real temp library: files on disk, restart, the plugin's files unchanged, no request to a CDN |
| helpers, not tests | | `test/t12-fixtures.ts`, `test/t12-fake-bridge.ts`, `test/fixtures/ink/plain.excalidraw.md`, `test/fixtures/ink/compressed.excalidraw.md` |
There is **no reference spec** (ISSUES row): the design's Draw ribbon belongs to a canvas *page* (Home, Insert, Draw, View) that Run 1 does not build; Distill's pen tool bar is its own (below), so there is nothing the same on both sides to compare.

Ticket Acceptance, bullet by bullet. **[T12-1]** draw strokes -> `ink-*.excalidraw.md` saved in `.assets/`, embed at the cursor, preview shows: `e2e` "the pen inserts the embed ...", "two pen strokes, Done ...", `e2e-electron` test 1. **[T12-2]** reopen -> the same elements, editable; a second save keeps element ids: `e2e` "a click on the preview opens the canvas again ...", `e2e-electron` test 1. **[T12-3]** the saved file matches the fixture's structure: `t12-format` "writing the file", `e2e` "the file is the plugin's layout"; the fixture file opens in Distill unchanged: `e2e` and `e2e-electron` "the plain fixture opens ...", "the plugin's own files ..."; **[T12-4]** the note body changes only by the embed line: `e2e` (the note is byte-equal after the drawing) and `e2e-electron` test 1. Build 1 (the tools) is `e2e` "the tools"; Build 4 (pointer pressure, palm rejection) is `e2e` "the pen's own input".

## Older tests: none change (one thing to know)
**T5 `e2e/t5-editor.spec.ts` "has the buttons of the design ..." and T9 `e2e/t9-integrations.spec.ts` "... a disabled one is disabled, not hidden ..."** both require `Draw with pen` to be **disabled** (T5: on a new note; T9: on a saved note, with a bridge that has no ink). **(A) The pen is enabled only where the bridge declares `ink`** (`window.distill.ink = { version: 1 }`; Electron's preload always has it, the T12 browser fake adds it, every older fake and the web build lack it), **and** the active note has a file. So no old test changes. Row in ISSUES.

## Names used by Vitest (new module `src/ink/format.ts`)
```ts
export const INK_SUFFIX = ".excalidraw.md"
export function newInkName(taken: Iterable<string>, id?: () => string): string   // "ink-<ULID>.excalidraw.md" (T2's newId); a name in `taken` gets a new id
export const isInkName: (name: string) => boolean       // exactly ink-<26 ULID characters>.excalidraw.md: the names Distill makes
export const isInkEmbed: (target: string) => boolean    // any target that ends in .excalidraw.md, case-insensitive: Obsidian's own names open as ink too (A)
export const inkEmbed: (name: string) => string         // "![[name]]" (the bare name, as SPEC)
export const inkAssetPath: (notePath: string, name: string) => string     // "<note>.assets/<name>"
export const inkPreviewPath: (notePath: string, name: string) => string   // "<note>.assets/<name without .md>.svg", the cached preview (A)
export function inkEmbedsIn(noteText: string): string[]  // targets of ![[...excalidraw.md]] embeds in order (a |size suffix cut off), none in code fences or inline code
export interface InkElement { id: string; type: string; x: number; y: number; width: number; height: number; isDeleted?: boolean; [k: string]: unknown }
export interface InkScene { type: "excalidraw"; version: number; source: string; elements: InkElement[]; appState: Record<string, unknown>; files: Record<string, unknown> }
export function parseInk(text: string): { ok: true; scene: InkScene; compressed: boolean } | { ok: false; reason: string }   // never throws
export function serializeInk(scene: InkScene, opts?: { compress?: boolean }): string   // deterministic; deleted elements dropped (A)
export function textElementsOf(scene: InkScene): { id: string; text: string }[]         // non-deleted text elements, in order
```
**The file (A: the plugin's layout; the fixtures are real-looking examples):** front matter with `excalidraw-plugin: parsed` (and `tags: [excalidraw]`; blank lines inside the fence allowed), the plugin's warning line, `# Excalidraw Data`, `## Text Elements` with one `<text> ^<element id>` line per text element, a blank line, `%%`, `## Drawing`, a fenced block ```` ```json ```` (plain) or ```` ```compressed-json ```` (lz-string `compressToBase64`, which the plugin may wrap over several lines), then `%%`. **Reading** takes either block (whitespace inside a compressed block ignored), CRLF, and the **last** `## Drawing` in the file (a text element's own text cannot hide the real block); it refuses with a reason (`/excalidraw/` no plugin key, `/drawing/` no section, `/json/` broken JSON or `/compress/` broken data, `/scene/` not a scene: `type` is not "excalidraw", `elements` not an array, an element with no string `id`, no `type` or no numeric `x`/`y`). **Writing** is plain `json` unless `compress: true`; **a drawing that was read compressed is written compressed, one read plain stays plain** (the UI passes `compressed` back, A), so Obsidian users keep their setting. Every field of every kept element is written as it came (ids included).

## Platform and bridge
```ts
Platform.ink: { status(): Promise<{ available: boolean }> }   // { available: true } only when `window.distill.ink` is an object with version 1; otherwise { available: false } (no member, any other shape, the web build); never throws
```
The bridge member carries nothing else: the drawing is saved through `platform.store` (`create` / `write`, extensions `.excalidraw.md` and `.svg` as any file in `.assets/`, no origin), read with `store.read`. No new IPC channel. Electron's `preload.cjs` exposes `ink: { version: 1 }`.

## UI ids and behaviour
| Where | Contract |
| --- | --- |
| toolbar `Draw with pen` (exact name, T5's) | enabled when `platform.ink.status()` says available **and** the active tab has a file; otherwise `disabled` with a `title`: `/pen\|ink\|not available/i` when unavailable, `/save\|no file\|empty/i` when the note has no file yet |
| a click | (1) a new name `newInkName`; (2) the drawing file `<note>.assets/<name>` is **created first** with an empty scene (`serializeInk`, no elements), (3) `![[name]]` inserted **at the cursor**, exactly, no newline fixing (A, as T9's Frag), (4) the canvas opens. A canvas closed with no stroke leaves the empty drawing and the embed (A). The note changes by that embed only |
| `ink-dialog` | `role="dialog"`, modal (A), over the editor; holds `ink-canvas` (the Excalidraw canvas area; Excalidraw's own UI chrome hidden, A), `ink-tools`, `ink-status` and `ink-close` ("Done") |
| `ink-tools` | Distill's own tool bar (the design's Draw ribbon: Select, Type, Pen, Highlighter, Eraser, Lasso, Shapes; "Insert space" is not built): buttons `ink-tool-select`, `ink-tool-type`, `ink-tool-pen`, `ink-tool-highlighter`, `ink-tool-eraser`, `ink-tool-lasso`, `ink-tool-shape`, each with `aria-pressed` (the active one true); the ink colours as buttons named `Black` `#0B0B0A`, `Slate` `#5C7474`, `Red` `#CC0414`, `Cobalt` `#345CC4` (the design's four; `data-color` the hex) |
| tools -> Excalidraw (A) | Pen = freedraw, `strokeWidth` 1 to 4, `opacity` 100, the chosen colour (default Black); Highlighter = freedraw with `strokeWidth` 8 or more and `opacity` 50 or less (default yellow `#ECD434`, the design's highlight); Eraser = the eraser tool (an erased element is dropped from the file); Lasso = the lasso tool (a loop selects the elements it encloses, Delete removes them); Select = the selection tool (a drag moves a selected element, its `id` stays); Type = the text tool (a click and typing makes a `text` element, Escape ends it); Shapes = the rectangle tool (A, the first shape) |
| saving | autosaves 600 ms after the last change (A) and when the canvas closes, through `store.write` with the revision it read; `ink-status` says `Saving...`, `Saved` or, when a change is not on disk, `Unsaved ink` (the design's "● Unsaved ink"). **A drawing opened and closed with no change is not written** (the plugin's files stay byte-identical). The element objects the user did not touch are written as they were; **ids never change on a re-save** |
| preview | the cached SVG `<note>.assets/<name without .md>.svg` (Excalidraw's `exportToSvg`), written beside the drawing at every save that changed the scene; rendered and cached when it is missing. Inline in the editor the embed shows `ink-preview` (an `img` of the SVG, loaded from the store, natural width above 0) in place of the `![[...]]` text while the cursor is not on that line (live preview, as T5's images); a click on it opens the canvas again with the same elements, editable |
| `ink-error` / `ink-missing` | an embed of a `.excalidraw.md` whose file cannot be read (`parseInk` refused) shows `ink-error` with the reason; a file that does not exist shows `ink-missing`. A click opens no canvas and changes no file |
| closing | `ink-close` and Escape (A) save and close, focus returns to the editor |
| pen input (A) | the canvas takes pointer events as they come: a stroke from `pointerType: "pen"` keeps its pressure (`simulatePressure: false`, `pressures` with more than one value when the pressure varied); **palm rejection:** while a pen pointer is down, a `touch` pointer is ignored (no element, no pan); mouse and a lone touch draw as usual. The Settings `pen` options (default tool, pressure, T14) pick the first tool and the pressure use; their values are not tested here |
| `state().ink` | `{ open, tool, color, elements, selected, saved, path }` (`elements` = non-deleted elements of the open drawing, `selected` = selected ones, `saved` = no unsaved change, `path` = the library-relative path of the open drawing, `null` when closed; `tool` one of `select type pen highlighter eraser lasso shape`; version stays 1, field added to `refState.ts`, `reference/HOOK.md` updated by the Coder) |

## Design vs spec (ISSUES rows to write)
1. **Design screen 4 is a canvas page** with a ribbon (Home / Insert / Draw / View), page containers and "Insert space"; the ticket builds only the pen inside a note. Distill's tool bar is its own and shows the design's Draw tools and four inks (ISSUES 4 stands).
2. **The highlighter** is a freedraw stroke with width and opacity (Excalidraw has no highlighter tool); **Shapes** is the rectangle only.
3. **Pressure and palm rejection** depend on the device; the tests send synthetic pointer events, the real iPad / pen check is Grant's (TESTER-NOTES).
4. **Compressed or plain on write:** the plugin default is compressed; Distill keeps what the file had and writes plain for a new drawing (a diffable file, no lz-string on the write path of new files) (A).

## Not tested (A)
Real pen and tablet hardware; the Obsidian plugin opening the files (Grant's check); handwriting recognition; free canvas pages; Excalidraw's own UI (menus, library, export); phone layout (T13); Excalidraw collaboration; the size of a large drawing; the Settings pen defaults' effect.
