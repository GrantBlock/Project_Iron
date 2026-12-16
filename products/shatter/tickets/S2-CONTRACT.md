# S2 contract (what the acceptance tests check)

Written by Lydia (Tester) before the code, from `S2.md`. The Coder builds to the names below; the tests are the definition of done. A wrong test goes to `ISSUES.md`, never edited by the Coder. Placeholders only: this repository is public. Lines marked (A) are assumptions the tests rely on.

Tests (all under `products/shatter/app/`):
- `src/collide/pinned.test.ts`, `src/collide/files.test.ts` (units, pure)
- `src/native/collide/files.test.ts` (main-side open and save with path checks, real temp folders)
- `src/shell/ClipList.s2.test.tsx` (the row action)
- `src/frag/FragAdapter.s2.test.tsx` (`collide:` thread keys survive `keepOnly`)
- `src/t1-package.test.ts` (edited by Lydia, Planner-approved: the no-"Collide" rule is widened, see section 4)
- `src/s2-scope.test.ts` (nothing under `products/collide/` changes; it passes today and guards the Coder)
- `e2e/s2-collide-tab.spec.ts` (browser, `?fake`, desktop 1440 x 900 and phone 390 x 844)
- `e2e-electron/s2-collide-tab.spec.ts` (real Electron, real files)
- fixtures: `tests/fixtures/collide/make.ts` (Collide files made with Collide's own `encodeCollide`, imported read only)

## 0. The Collide seam (chosen from Collide's code, read only)

Collide has **no entry that renders its editor for one document without its window chrome**. `App.tsx` is `<Shell />`, and `Shell.tsx` (1359 lines) owns tabs, Recents, the open/save glue (`openCollideBytes`, `saveCollide`) and the `window.__collide` hook; none of that is exported. Without editing Collide, the nearest clean pieces are:

| Need | Mounted from Collide (read only, through the `@collide/*` alias) |
| --- | --- |
| Snip tab (a `.collide` snip package, or a PNG) | `editor/EditorShell.tsx`: `SnipEditor` + `createSnipSession` + `loadImage` + `loadPictures` + `defaultPen`; `apiRef.current.collidePackage(title)` gives the `SnipPackage` to save |
| Markdown tab (a `.collide` Markdown package, or an `.md`) | `markdown/MarkdownEditor.tsx`: `MarkdownEditor` + `createMdSession` + `defaultMdPen`; `apiRef.current.collideContent()` gives `{ text, shapes, preview }` |
| Header with Collide's own `Save` button | `shell/parts.tsx`: `WsHead` (the `head` render prop both editors take); its `onSave` is Shatter's save (below), so the button is exactly Collide's: `aria-label="Save"`, `data-testid="save-markup"` |
| The file format | `io/collideFile.ts`: `decodeCollide` (open), `encodeCollide` (the only writer of `.collide` bytes), `collideFileName`; `io/markupStore.ts`: `MemoryMarkupStore` (the `store` prop of `SnipEditor`; Shatter never uses it to save, saving is Shatter's IPC) |

The save glue Shell.tsx keeps private (`saveCollide`: build the package from the editor api, then `encodeCollide`) is **re-written in Shatter** (`CollideTab.tsx`, about 40 lines over the exported pieces above). That duplicated glue is the seam: write it as an `ISSUES.md` row for Collide's next run ("export `openCollideBytes` / `saveCollide` or a `CollideDocument` component so Shatter need not copy the glue"). Collide's PDF tab (`pdf/PdfEditor.tsx`) is out of S2 (a `.pdf` is not opened; S2.md lists `.collide`, snip, Markdown).

If the Coder finds a smaller entry, the tests do not care: they pin the DOM and names below, not the import list.

## 1. Pinned version: `src/collide/pinned.ts` (new)

```ts
export const COLLIDE_PIN: { readonly version: string };          // "0.1.2" today = products/collide/app/package.json "version"
export function pinMismatch(pinned: string, actual: string): string | null;
```
- `COLLIDE_PIN.version` is a plain `x.y.z` literal. The test reads `products/collide/app/package.json` and fails on any difference (the message says to bump the pin on purpose, with its own test run).
- `pinMismatch(pinned, actual)`: `null` when the two strings are identical; else a cause-and-fix message that contains both versions and the word "pinned". No leniency (`""`, `"0.1"`, `"0.1.2-beta"`, `"v0.1.2"`, `" 0.1.2"` all mismatch).
- (A) Frag's Host API is not Collide's; the pin carries only Collide's version.

## 2. Pure file rules: `src/collide/files.ts` (new, no Node or Electron imports; the page and main both import it)

```ts
export type CollideFormat = "collide" | "png" | "markdown";
export function fileKind(name: string): CollideFormat | null;                 // by extension, case-insensitive: .collide, .png, .md; else null
export function saveTarget(file: string): { file: string; format: "collide" | "markdown" } | null;
export function collideThreadKey(file: string): string;                          // "collide:<file name>" (either separator)
export function isInsideFolder(path: Pick<typeof import("node:path"), "resolve" | "relative" | "isAbsolute" | "sep">, root: string, target: string): boolean;
```
- `saveTarget`: `.collide` -> itself, format `collide`; `.md` -> itself, format `markdown` (Markdown saves as Markdown); `.png` -> the same folder and name with `.collide` (a PNG snip saves as a `.collide` beside it; the PNG is never the target); anything else `null`. Separators (`/` or `\`) and the folder part are kept as given.
- `collideThreadKey`: the Frag thread key of the tab (S2.md default 4): `collide:board.collide`. (S16's `keepOnly` drops only non-app keys; `collide:` keys are thread keys of files, in memory like the others. Planner confirmed: `FragKeeper` treats a key that starts with `collide:` like an `http` app key: `keepOnly` (a session delete) never drops it; tested in `src/frag/FragAdapter.s2.test.tsx`.)
- `isInsideFolder(path, root, target)`: true when `target` is a file strictly below `root`, after `path.resolve` (so `..` is resolved first). The folder itself, a sibling sharing a prefix (`/save/s1` vs `/save/s10`), a path that climbs out with `..`, another drive or a UNC path (win32), a relative or empty path: false. With `path.win32` the comparison ignores case. The tests run it with both `path.posix` and `path.win32`.

## 3. Main side: `src/native/collide/files.ts` (new; Node pieces passed in, never imported)

```ts
export interface CollideTabFilesDeps {
  fs: Pick<typeof import("node:fs"), "readFileSync" | "writeFileSync" | "realpathSync" | "lstatSync" | "statSync" | "existsSync" | "readdirSync" | "mkdirSync" | "renameSync">;
  path: typeof import("node:path");
  sessionFolder(sessionId: string): string | null;   // <save location>/<slug>, null for an unknown session
  collideFolders(): string[];                         // Settings -> Collide folders (collide/folders.ts readFolderList().folders)
}
export type CollideRef = { sessionId: string; clipId: string } | { sessionId: string; file: string };
export interface CollideOpened { file: string; name: string; format: "collide" | "png" | "markdown"; bytes: Uint8Array; annotations?: string }
export interface CollideTabFiles {
  open(ref: unknown): CollideOpened;                 // args come from the page: unknown until checked
  save(ref: unknown, bytes: unknown): { file: string };
}
export function createCollideTabFiles(deps: CollideTabFilesDeps): CollideTabFiles;
```
- **Allowed folders: the session's own folder and the Collide save folders (`collideFolders()`), nothing else.** Every path is resolved (`isInsideFolder`) and then checked again on disk with `realpathSync` of the file (or, for a file that does not exist yet, of its folder): a symbolic link or linked folder that leaves the allowed folders is refused (open and save; the target of the link is never read or written). `..`, a relative path, an empty or non-string `file`, another drive or a UNC path: refused. Refusal = `Error` whose message names the file and says it is not in "the session folder or a Collide folder" and how to fix it (the tests match `/session folder or a Collide folder/`).
- **open by clip id** (`{ sessionId, clipId }`; the id is checked like a plain name, `../c1` refused): main reads `<session>/clips/<clipId>.json` (the T4 Clip, zod `ClipSchema`) and picks the file: `snip` -> `source.png`, plus the text of the `annotations.json` beside it when there is one (Planner: yes, a snip's callouts show; see "Snip annotations" below); `markdown` -> its one `.md`; `file` -> its `.collide`; any other type or file name -> refused. Result `file` is the absolute path, `name` its base name, `format` from `fileKind`, `bytes` as stored.
- **Snip annotations (Planner S2 answer 1: YES).** For `format: "png"` named `source.png`, when `annotations.json` exists in the same folder, `open` returns its text as stored in `annotations` (UTF-8 string, main does not parse it); absent otherwise (no file, a `.collide`, Markdown). This holds for open by clip id and open by file (a markup folder in a Collide save folder). The page applies it with **Collide's own `parseAnnotations`** (`io/markupStore.ts`, imported read only) and loads the shapes into the snip session: `viewer.collide.shapes` is the annotation count on open (a snip with one annotation opens with `shapes` 1), and Save writes them into the `.collide`. A text `parseAnnotations` rejects shows Collide's own `MarkupError` text in Shatter's toast (`role="alert"`) and no Collide view. The browser fake returns `annotations` the same way.
- (A, Planner confirmed) **A PNG whose sibling `.collide` of the same stem exists opens the `.collide` instead** (`format: "collide"`, `name: "source.collide"`, no `annotations` field: the package holds the shapes), so saved work is not lost when the clip is opened again. `source.collide` is kept beside the PNG; the PNG and `annotations.json` are never written.
- **open by file** (`{ sessionId, file }`): a file in an allowed folder with a supported name (`fileKind` not null). A name Collide cannot open (`.txt`, `.pdf`) is refused.
- **save** (`ref` is `{ sessionId, file }`, the `file` an earlier `open` returned): writes `bytes` exactly (no re-encoding) to `saveTarget(file).file` and returns `{ file }` of what was written. Checks on `bytes` (a `Uint8Array`): for the `collide` format a zip package (`PK` header, at least 22 bytes; a package is never accepted for a `.md`); for `markdown` anything that does not start with `PK` (an error message mentioning "Markdown" for a package). A PNG `file` is never written; its `.collide` sibling is. Nothing is left behind next to the target on success (no temp file name remains: write a temp name then rename, or write directly). A save outside the allowed folders or through an escaping link throws and the target is untouched.
- The bytes come from Collide's own writer on the page: `encodeCollide(pkg)` for a package, the text's UTF-8 for Markdown. Main never builds Collide bytes.

### IPC and bridge (`ipc.ts`, `bridge.ts`, `electron/preload.cjs`)

| Method (`INVOKE_CHANNELS`) | Channel | `window.shatter.collide.*` |
| --- | --- | --- |
| `collide.open` | `shatter:collide-open` | `open(ref: CollideRef): Promise<CollideOpened>` |
| `collide.save` | `shatter:collide-save` | `save(ref: { sessionId: string; file: string }, bytes: Uint8Array): Promise<{ file: string }>` |

Added beside the existing `folders()` and `saveFolders()` of `bridge.collide`. The page sends ids and paths only; main resolves and checks. A failure reaches the page as an `Error` with main's cause-and-fix message (`errorText`). (A) `window.shatter.collide.pathOf(file: File): string` (Electron `webUtils.getPathForFile`, for a dropped file) is the drop's path; it is not tested in Electron (Playwright cannot drop a real path), the browser spec drops a `File`.

## 4. Renderer

### The transfer list row (`ClipList.tsx`)
- `ClipList` gains `onOpenCollide?: (c: Clip) => void`. A row shows a button with accessible name exactly `Open in Collide` (the `acts` group, beside Copy / Unpin / Open) when `onOpenCollide` is given and the clip is not `pullOnly` and is: `type: "snip"`; `type: "markdown"`; or `type: "file"` with a file named `*.collide`. Origin does not matter. No such button on text, image, other files, pull-only clips, or without the prop. T5's `Open` button is unchanged.
- "Collide" is allowed in the user-visible strings of this ticket only as the exact string literals `"Open in Collide"` and `"Collide"` (the tab type's name), plus what T4 already allowed (Settings -> Collide folders, the `collide: "Collide"` origin label, `src/native/collide/`). `src/t1-package.test.ts` is widened by Lydia for exactly these two (Planner-approved, ticket S2) and has a test that every other form (`"Open in Collide now"`, `"Collide tab"`, a toast, a title, a longer label) still fails. The Coder does not edit that file.

### The tab / view kind (`viewer.kind: "collide"`)
- Opening replaces the session's one view (Planner confirmed, like S13's Open): any web, VNC or earlier Collide view of the session in front is replaced; with no session in front, `Open in Collide` is not offered (the Clipboard list needs a session anyway). Each session keeps its own Collide view when you switch session tabs.
- Page module `src/collide/CollideTab.tsx` (new): props `{ sessionId: string; file: CollideOpened; onSaved(file: string): void; onError(e: unknown): void; backend: CollideBackend }`; `src/collide/backend.ts` (new): `CollideBackend { open(ref), save(ref, bytes) }` (desktop: `window.shatter.collide`; browser `?fake`: `src/collide/collideFake.ts`, dev-only). Mounts Collide's `SnipEditor` or `MarkdownEditor` (see section 0) under Collide's `WsHead`. Opening a bad package shows Collide's own `MarkupError` text (`decodeCollide`'s cause-and-fix) in Shatter's toast (`role="alert"`) and no Collide view; nothing crashes.
- DOM: `data-testid="collide-tab"` wraps header and editor; `data-testid="collide-area"` is the editor area under the header (Collide's toolbar, canvas or CodeMirror page) and carries **`data-frag-capture="collide"`**. Exactly one `[data-frag-capture]` in the document with a Collide view in front (S14 contract: one per view; `captureRect()` is unchanged). The canvas (`data-testid="canvas"`) lies inside it.
- Collide's own names are kept: header button `Save` (inside `collide-tab`), toolbar `Markup tools` (snip) / `Markdown tools`, tool button `Rectangle`, the CodeMirror page `.cm-content`. Shatter adds no second Save button inside `collide-tab`.
- **Save** (`WsHead onSave`): snip: `editor.collidePackage(title)` -> `encodeCollide` -> `backend.save`; Markdown tab of a `.collide`: `collideContent()` -> `{ kind: "markdown", ... }` package -> `encodeCollide` (the package's `pictures` are kept from the opened package); an `.md` file: the text's UTF-8 bytes, not a package; a PNG snip: `encodeCollide` of the snip package, written as the `.collide` beside the PNG. After a successful save the tab's `file`/`name`/`format` are what was written (a PNG tab becomes `source.collide`, format `collide`), `dirty` is false (Collide's `onDirty(false)` / `markSaved`). A failed save leaves `dirty` true and shows main's message.
- **Opening** is from the row action and from a file dropped on the viewing area (`dragover` + `drop` with a `File` named `*.collide`, `*.png` or `*.md`; anything else is ignored with a toast). (A, Planner confirmed) A dropped file is enough for files in Collide folders: no new list of "recent" or "known" files is kept; the desktop check is only "the path is in the session folder or a Collide folder". In the browser build a dropped file's id is `fake/dropped/<name>`; on the desktop `pathOf(file)` gives the path and main checks it (it must be in an allowed folder, else the refusal toast).
- Frag: thread key `collideThreadKey(file)` for the Collide view in front (`FragAdapter.threadKey`, the hook's `frag.threadKey`, desktop only; the Electron spec asserts it only when the `frag` hook is present, Planner confirmed). Label: `Shatter · <file name>` (A). The captured rect is `collide-area`'s.

### The hook (`reference/HOOK.md`, version 1; document it there)
`window.__shatter.state().viewer` gains, **present only while a Collide view is in front** (absent otherwise, so `Shell.test.tsx` and every existing exact-state test stay unedited):
```ts
viewer.kind?: "collide";
viewer.collide?: { name: string; file: string; format: "collide" | "markdown" | "png"; dirty: boolean; shapes: number; text: string | null };
```
`name` = base name of `file`; `file` = the path (browser fake: `fake/<clipId>/<name>`); `format` as opened/saved (section 3); `dirty` = Collide's unsaved flag; `shapes` = number of items in the snip document (the `annotations.json` shape count for a PNG snip with a markup folder, 0 for a bare PNG; the Markdown page's shape count for Markdown); `text` = the Markdown text (null for a snip). `viewer.mode` is `"control"`, `viewer.frame` is `"fit"`, `viewer.shortcut` is `null`, `stale` false.

### The browser door (dev-only, `?fake`, never in a production build, never without `?fake`)
`window.__shatterFake.collideFiles` (Collide's memory store stands behind it):
```ts
put(clipId: string, name: string, base64: string): void;   // the bytes of a clip's file (called before clipAdded)
read(file: string): string | null;                          // base64 of the file's current bytes (after a save), null if none
writes(): string[];                                          // the file ids written by Save, in order
```
File ids are `fake/<clipId>/<name>`. In the fake, `open({clipId})` applies section 3's rules (snip -> `source.png`, the `.collide` sibling wins when saved) and `save` applies `saveTarget` and the same byte checks, so the browser flow shows the same file behaviour as the desktop.

## 5. What the tests pin, by flow

Unit and component: sections 1 to 3 and the row action. Browser (`?fake`), each with the session in front and one clip injected by `__shatterFake.clipAdded`:
1. A `.collide` snip package opens (`viewer.kind` `collide`, `format` `collide`, `shapes` 1); Collide's canvas, toolbar and `Save` are inside `collide-tab`; exactly one `[data-frag-capture="collide"]`, on `collide-area`, containing the canvas.
2. Snip package: draw a Rectangle -> `shapes` 2, `dirty` true -> Save -> `dirty` false; the stored file reads back with Collide's `decodeCollide` as a snip with 2 shapes; open another Collide item and this one again: `shapes` 2.
3. Markdown package: type at the end of the text -> Save -> the stored file is still a `markdown` package containing both the old and the new text; reopening shows the text in `.cm-content`.
4. An `.md` clip: Save writes the text itself (does not start with `PK`, starts with the original first line, contains the edit); `writes()` is exactly `["fake/<id>/<name>.md"]`; reopening shows the edit.
5. A snip clip (PNG + annotations.json with no shapes): opens as `png`, `shapes` 0; draw -> Save: the `.collide` appears beside (`fake/p1/source.collide`), the PNG is byte-identical, `writes()` is only the `.collide`; the tab now says `source.collide`; opening the clip again opens the `.collide` with `shapes` 1.
5b. A snip clip (PNG + annotations.json with one annotation): opens as `png` with `shapes` 1 (the existing callout shows); draw -> 2; Save -> the `.collide` holds 2 shapes. A clip whose `annotations.json` does not parse: Collide's `Could not open` text in the toast, no Collide view for it.
6. A dropped `.collide` opens (`fake/dropped/dropped.collide`) and saves back to it.
7. Two sessions: a Collide view belongs to its session; switching tabs keeps one capture element per view.
8. A text file renamed `.collide`: the error toast, no Collide view, no crash.
9. Phone 390 x 844: a Markdown `.collide` opens, `Save` is visible, no horizontal page scroll, one capture element.
10. At start (no `?fake`): no `__shatterFake`, no `viewer.kind`, no `collide-tab`.

Electron (`xvfb-run -a pnpm e2e:electron --trace off -g s2`; clips are POSTed to this PC's host with the access password set through `window.shatter.host.setPassword`, so they are real files in `<save>/<slug>/clips/<id>/`):
1. A Markdown `.collide` clip: open, type, Save: the file on disk is a package whose text has the edit (Collide's reader), still starts with `PK`; `frag.threadKey` is `collide:<name>` when the Frag hook exists; reopen shows the edit.
2. An `.md` clip saves as Markdown on disk; a snip clip (PNG + `annotations.json` with one annotation) opens with `shapes` 1, a drawn rectangle makes 2, Save writes `source.collide` beside it with 2 shapes, the PNG unchanged, and opening the clip again shows 2.
3. The bridge on a temp Collide save folder (set with `collide.saveFolders([dir])`): open and save a file there (the saved bytes equal Collide's writer's bytes exactly); a file in a folder that is not allowed, a `..` path out of the Collide folder, a relative path, a link out of the folder: refused with the message above and the target untouched; with the folder setting cleared the same file is no longer allowed.

## 6. Out of scope (S2.md)
The Collide sidebar in Shatter (S3), PDF tabs, Live/Mark, Collide's updates feed, (`annotations.json` is applied now, Planner answer 1.)
