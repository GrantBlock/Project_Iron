<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T2 contract: what the tests need (Lydia, Team A)

Written before the code, for the Coder. The ticket (`../../tickets/T2.md`) is the source; where it is silent the choice is marked **(A)** and is the smallest one that fits. Nothing here changes a decision; if you think an (A) is wrong, put a row in `ISSUES.md`, do not edit the tests. Paths are relative to `products/distill/app/`.

## Dependencies
`yaml`, `ulid` (pre-approved in PLAN.md for T2) and `zod` (named in the ticket). Add them to `package.json`. `src/model/` non-test files import only relative modules and those three.

## Module
Everything is exported from `src/model/index.ts` (the tests import `./index`). Other files in `src/model/` are free. Every source file starts with `// SPDX-License-Identifier: AGPL-3.0-only`. No `fs`, `path`, `os`, `electron`, `node:*`, network libraries, `fetch`, `process.`, `window.` (checked by `src/model/t2-fixtures-purity.test.ts`).

## Types and exports

```ts
export type Ai = "manual" | "enabled";
export interface NoteIssue { key: string; message: string }      // e.g. { key: "ai", message: "ai must be manual | enabled" }

export interface Note {
  raw: Uint8Array;                                // the bytes of this note as it now is (for a note from parseNote: the input, byte for byte)
  frontMatter: Record<string, unknown> | null;    // parsed YAML mapping, ALL keys incl. unknown, in file order; null = file has no front-matter
  body: string;                                   // text after the closing `---` line and its newline; BOM removed; original CR LF kept; whole text if no front-matter
  id: string | null;                              // frontMatter.id if a valid ULID, else null
  ai: Ai;                                         // "manual" unless frontMatter.ai === "enabled" (a bad value gives "manual" plus an issue)
  issues: NoteIssue[];                            // schema problems found on read; [] when none. Never thrown.
}

parseNote(bytes: Uint8Array): Note                          // never throws, never mutates `bytes`; does not rewrite anything
serializeNote(note: Note): Uint8Array                       // a new array; equal to the bytes the note represents; unchanged note => same bytes as parsed

updateFrontMatter(note: Note, changes: Record<string, unknown>): Note
stampForSave(note: Note, now: string, makeId?: () => string): Note
setBody(note: Note, body: string): Note

newId(timeMs?: number): string
isValidId(s: unknown): boolean
titleOf(note: Note, fileName: string): string
fileNameFor(title: string): string

parseLinks(src: Note | string): Link[]
parseTags(src: Note | string): TagRef[]
collectTags(note: Note): string[]
parseAliases(note: Note): string[]
parseTasks(src: Note | string): Task[]
parseHeadings(src: Note | string): Heading[]
parseHighlights(src: Note | string): Highlight[]
parseQuotes(src: Note | string): Quote[]
parseCallouts(src: Note | string): Callout[]
classifyAttachment(target: string): { kind: AttachmentKind; ref: "assets" | "jolt-link" }

noteFrontMatterSchema            // zod object schema (see below)
type NoteFrontMatter = z.infer<typeof noteFrontMatterSchema>
type AttachmentKind = "image" | "pdf" | "excalidraw" | "audio" | "transcript" | "ai-notes" | "file"
```

### Shapes (field names exact; `toEqual` is used, so no extra fields on these items except `Link.raw` and `Task` extras noted)
```ts
Link      { type: "wiki" | "markdown"; embed: boolean; target: string; heading: string | null; block: string | null; label: string | null; line: number; raw: string }
TagRef    { tag: string; line: number }                              // tag without `#`, original case
Task      { text: string; done: boolean; line: number }              // extra fields allowed; the tests pick text, done, line
Heading   { level: 1|2|3|4|5|6; text: string; line: number }
Highlight { text: string; line: number }
Quote     { text: string; line: number; endLine: number }            // lines joined with "\n", leading `>` and one optional space removed
Callout   { type: string; title: string; fold: "+" | "-" | null; body: string; line: number; endLine: number }
```
`line`/`endLine` are **1-based line numbers in the whole file** (front-matter lines count, the BOM does not). With a plain `string` argument they are 1-based in that string (A). Items come in document order (by line, then column). Text never contains `\r`.

## Behaviour

### parseNote / serializeNote
- Front-matter = the very first line (after an optional BOM) is `---`, a later line is exactly `---` (or `...`, A), and the YAML between parses to a mapping (an empty block gives `{}`). Line ends may be LF or CRLF. Anything else (unclosed block, `---` later in the file, invalid YAML (A)) means `frontMatter: null` and the whole text (minus BOM) is the body.
- `serializeNote(parseNote(b))` equals `b` for every file, including empty, whitespace-only, BOM, CRLF, no trailing newline, and files whose front-matter is odd. Use the `yaml` package's Document API (`parseDocument`) and keep the original slice for unchanged notes.
- Bad `ai:` (anything but `manual`/`enabled`): `note.ai === "manual"`, `issues` has `{key: "ai", message}` and the message contains both `manual` and `enabled`; the file text stays as it was, also through later edits and saves.
- Other schema failures (bad `created`, bad `source`, ...) are also `issues` entries, never exceptions (A).

### updateFrontMatter
- Sets each key in `changes`. Existing key: its value is rewritten in place (key order, comments on other lines, other keys byte for byte). A new key is appended at the end of the mapping. `undefined` removes the key and only its lines. Setting a key to a value equal to the current one changes no byte. Writing a string array may use flow or block style (A: keep the style of the existing value; flow for new keys).
- Note with no front-matter: creates the block with the keys in `changes` order, body bytes unchanged.
- New front-matter uses the note's line end (CRLF if the body/front-matter uses CRLF, else LF), the BOM stays first, a BOM is never added. Returns a new `Note` (re-parsed, so `id`, `ai`, `issues`, `raw`, `frontMatter` are consistent); the input note is not changed.
- ISO timestamps are written plain: `updated: 2026-12-13T09:00:00Z`.

### stampForSave(note, now, makeId = newId)
`now` is an ISO-8601 UTC string. Returns a note where:
1. `id`: valid ULID kept; missing => `makeId()`; present but invalid => replaced with `makeId()` and the old value stored as `distill-old-id` (A: a plain scalar, appended). Parsing alone never changes an id.
2. `created`: set to `now` only if missing.
3. `updated`: always set to `now`.
4. A note without front-matter gets exactly `---<eol>id: <id><eol>created: <now><eol>updated: <now><eol>---<eol>` in front of the old text (after the BOM if any); the body bytes are unchanged (empty file => just that block). Order for new keys: id, created, updated.

### setBody(note, body)
Replaces only the body text; front-matter bytes (or absence) and BOM unchanged.

### newId / isValidId
- ULID: 26 characters from Crockford base32 `0-9A-HJKMNP-TV-Z`, upper case. `isValidId` is true for exactly that pattern (26 chars, first char <= `7`, A: lower case is invalid).
- `newId()` monotonic within a process (ids ascend, A: `ulid`'s `monotonicFactory`). `newId(timeMs)` uses that time for the first 10 characters (`newId(0)` starts `0000000000`, `newId(1)` `0000000001`, `newId(32)` `0000000010`); an explicit time bypasses the monotonic state (A).

### titleOf(note, fileName)
1. `frontMatter.title` if it is a non-blank string (trimmed);
2. else the first `# H1` outside code (text trimmed, closing `#`s removed);
3. else `fileName` without folders and without a trailing `.md` (case-insensitive; other dots stay). `fileName` may be a relative path with `/` (A: also `\`).

### fileNameFor(title) (returns the name **without** `.md`) (A)
Remove `\ / : * ? " < > |` and control characters (U+0000-U+001F); trim leading and trailing dots and spaces; cut to 120 characters, then trim again; if the part of the result before the first `.` (case-insensitive) is `CON PRN AUX NUL COM1-COM9 LPT1-LPT9`, append `_` to that part (`CON` => `CON_`, `con.txt` => `con_.txt`, `nul.md` => `nul_.md`; `Console` unchanged; Planner decision (A), review r1); if empty, `Untitled`. Order: remove, trim, cut, trim, reserved check, empty check.

### Parsing rules (all take `Note | string`, scan the body only, never the front-matter)
- **Code is skipped:** fenced blocks (``` and ~~~, closing fence of the same kind), inline code spans, and indented code (4+ spaces or a tab after a blank line, A). Nothing is found inside them.
- **Links** `[[Note]]`, `[[Note|label]]`, `[[Note#Heading]]`, `[[Note#^block]]` (block = id without `^`; `target` is the note), `[[#Heading]]` (target `""`), `![[file]]` (`embed: true`). `[text](path)` markdown links and `![alt](path)` (`embed: true`); `type: "markdown"`, `target` percent-decoded and `<angle brackets>` removed (A), `#Heading` split off into `heading`. Markdown links to a URL scheme (`http:`, `https:`, `mailto:`, ...) or to `#only` are not returned (A). `raw` is the exact source text. An unclosed `[[` is not a link. Links inside callouts and quotes are found.
- **Tags** `#tag`, `#nested/tag`; chars: letters (any script), digits, `_`, `-`, `/`; at least one non-digit; preceded by start of line or whitespace or `(`/`[`/`{`/`,`/`;`/`"`/`'` (not by a word character); trailing `.,:;!?)` and a trailing `/` are not part of it; `# Heading` (hash then space) is not a tag but `## Title #tag` finds `tag`; not inside code, inline code, URLs (`https://x/y#z`, `<...>`), or front-matter. `parseTags` = inline tags only, with lines, in order, duplicates kept. `collectTags(note)` = front-matter `tags` (array, comma string or single string; a leading `#` removed) followed by inline tags, deduplicated case-insensitively keeping the first spelling.
- **Aliases** `parseAliases`: front-matter `aliases` (array or single string), strings only, in order.
- **Tasks** `- [ ] text`, `- [x]`/`- [X]`; bullets `-`, `*`, `+`; any indent; needs a space after `]`; `text` = rest of the line trimmed (highlight marks etc. stay). Other status characters are not tasks (A). Tasks inside callouts/quotes (`> - [ ] x`) are found (A).
- **Highlights** `==text==` on one line, not empty, several per line, not in code.
- **Quotes** `> text` blocks that are not callouts; consecutive `>` lines are one quote; a blank line ends it.
- **Callouts** `> [!type] Title`, `> [!type]- Title` (fold `-`), `+`; `type` lower-cased; `title` `""` if absent; body = the following `>` lines with the marker removed, joined with `\n`; ends at the first line without `>`; a nested callout stays part of the outer one (A).
- **Headings** ATX only (`#` to `######`, a space, text; closing `#`s removed; empty text is not a heading); setext headings are ignored (A).

### Schema `noteFrontMatterSchema` (zod)
All keys optional: `id` ULID string; `title` string; `created`, `updated` strings matching `^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$`; `tags` string[]; `aliases` string[]; `ai` enum `manual | enabled` default `manual`; `source` `{ app: frag | jolt | hoard | collide, ref: string }` (the inferred `source.app` type is exactly that literal union; `src/model/` is skipped by T1's no-Collide check, it holds data ids). Unknown keys pass through (`.passthrough()`). A bad `ai` gives an issue with `path: ["ai"]` and a message that names `manual` and `enabled`.

### classifyAttachment(target)
`ref`: `jolt-link` if the target starts with `jolt://`, `/`, `\\`, or a drive letter (`C:\`, `C:/`); else `assets` (A: anything relative, including `<note>.assets/...`). `kind` by file name, case-insensitive, `#fragment` and `?query` ignored, checked in this order: ends `.transcript.md` => transcript; ends `.excalidraw.md` or `.excalidraw` => excalidraw; base name `ai-notes.md` => ai-notes; `.png .jpg .jpeg .gif .webp .svg` => image; `.pdf` => pdf; `.m4a .mp3 .wav .ogg .webm .flac` => audio; else file.

## Files the tests use
- `test/fixtures/vault/`: 50 `.md` notes (nested folders, an invented Obsidian vault with `.obsidian/*.json`). Never edit.
- `test/fixtures/expected.json`: hand-written results for 10 fixtures; omitted lists are `[]`, omitted link `heading/block/label` are `null`, omitted callout `fold` is `null`.
- `test/t2-helpers.ts`: fixture loader (test only).

## Tests (`pnpm test`)
| File | Covers |
| --- | --- |
| `src/model/t2-roundtrip.test.ts` | byte-exact round trip for 50 fixtures; structure; `updated` changes one line; unknown keys/comments/order survive a `tags` edit; first save; invalid id; bad `ai` |
| `src/model/t2-title.test.ts` | `titleOf`, `fileNameFor` (incl. reserved names with an extension), `newId` |
| `src/model/t2-parse.test.ts` | 10 hand-written fixtures; link/tag/task/highlight/quote/callout/heading cases; code, URL and CRLF handling |
| `src/model/t2-schema-attach.test.ts` | zod schema; `classifyAttachment` |
| `src/model/t2-fixtures-purity.test.ts` | fixture shape (50, `.obsidian/`, odd cases, invented data); `src/model/` purity and SPDX |

## Not covered (out of scope or left to the Coder)
Disk and watcher (T3); link resolution and rename (T6); setext headings; YAML anchors/merge keys; performance.

### Bytes that are not UTF-8 (review r1, must-fix 3)
A body byte sequence that is not valid UTF-8 (e.g. `0xFF`) must survive `stampForSave` (first save), `updateFrontMatter` and `setBody` (which leaves the front-matter bytes alone): every byte after the front-matter is kept as written.
