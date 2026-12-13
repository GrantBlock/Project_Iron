<!-- SPDX-License-Identifier: Apache-2.0 -->
# T9b contract: `@netting/jolt-format` (Lydia)

The Coder (Hrongar) writes `products/jolt/format/src/` so that `pnpm test` in `products/jolt/format/` passes; the tests are never edited by the Coder. Everything marked (A) is a choice the tests made where `products/netting/README.md` ".jolt file format" and `SPEC.md` are silent (the .jolt spec rev 3 is not in the repo). Scaffolding already in place (Lydia): `package.json` (`@netting/jolt-format`, private, Apache-2.0, dependencies `zod ^4.6.7` and `fflate ^0.8.2` only, devDependencies typescript, vitest, @types/node), `tsconfig.json`, `vitest.config.ts`, `pnpm-lock.yaml`. `fflate` is Collide's own dependency (`products/collide/app/package.json`), so PLAN.md needs no new approval; the Coder notes it in PLAN.md.

| Test file | What it checks |
| --- | --- |
| `test/roundtrip.test.ts` | read, write, plain zip, `export` stub, `DEFAULT_LIMITS` bounds |
| `test/manifest.test.ts` | `ManifestSchema`, `kindOf` |
| `test/safety.test.ts` | zip-slip, duplicates, zip-bomb caps |
| `test/addEntries.test.ts` | `addEntries` |
| `test/merge.test.ts` | `mergeJolt` |
| `test/purity.test.ts` | SPDX, no `node:`, no import from `../app`, dependencies |
| `test/rawzip.ts` | the tests' own zip writer/reader and fixtures (used by the app's e2e too: `../../format/test/rawzip`) |

Run: `pnpm install && pnpm test && pnpm typecheck` (the tests cannot pass before `src/index.ts` exists).

## Files

`src/index.ts` exports everything below (first line of every file in `src/`: `// SPDX-License-Identifier: Apache-2.0`). Browser, Electron and Node safe: only `zod` and `fflate`, no `node:`, no `Buffer`, no `process`, no import from outside `src/`.

## API

```ts
type JoltKind = "generic" | "app-session";
type Manifest = z.infer<typeof ManifestSchema>;
interface Entry { path: string; size: number; bytes?: Uint8Array }
interface Limits { maxTotalBytes: number; maxEntries: number }
const DEFAULT_LIMITS: Limits;                       // (A) 1000 <= maxEntries <= 100_000; 16 MiB <= maxTotalBytes <= 2 GiB
class JoltFormatError extends Error { code: ErrorCode }
type ErrorCode = "bad_zip" | "bad_manifest" | "unsafe_path" | "duplicate_path" | "too_large" | "too_many_entries"
               | "missing_bytes" | "not_jolt" | "id_mismatch" | "bad_name";

const ManifestSchema: z.ZodType<Manifest>;
function kindOf(m: Manifest): JoltKind;             // ownerApp present -> "app-session", else "generic"
function readJolt(bytes: Uint8Array, opts?: { name?: string; limits?: Partial<Limits> }): { manifest: Manifest; entries: Entry[] };
function writeJolt(input: { manifest: Manifest; entries: { path: string; bytes: Uint8Array }[] }): Uint8Array;
function addEntries(bytes: Uint8Array, files: { path: string; bytes: Uint8Array; kind?: string; title?: string }[], opts: { modified: string; limits?: Partial<Limits> }): Uint8Array;
function mergeJolt(base: Uint8Array | undefined, mine: Uint8Array, theirs: Uint8Array,
                   opts: { theirDevice: string; limits?: Partial<Limits> }): { bytes: Uint8Array; copies: { path: string; copyPath: string }[] };
export { exportItem as export };                    // `export(itemId: string, target: string, purpose: string): never | Promise<never>`
```

Every function throws `JoltFormatError` with the `code` the tests name; a refused archive is refused whole.

## Manifest (`ManifestSchema`)

zod object, **unknown keys kept** (A, newer writers). Fields (rev 3 names from the Netting README; shapes are (A)):

| Field | Type | Rule |
| --- | --- | --- |
| `formatVersion` | number | exactly `1` (A: 2 and above refused, so a newer file reads as a plain zip, below) |
| `id` | string | non-empty |
| `ownerApp` | `"collide" \| "frag"` | optional; absent = generic |
| `title` | string | non-empty (A) |
| `sourceDevice` | string | non-empty, the device *name* such as `pc-1` (A) |
| `sessionRef` | string | optional |
| `created`, `modified` | string | ISO 8601 date-time (`Date.parse` finite and a `T` form such as `2026-01-01T10:00:00.000Z`) |
| `version` | integer | `>= 1`; raised by 1 on every save (A) |
| `primary` | string | optional "primary entry": a safe entry path |
| `items` | `{ path, kind?, title?, addedAt? }[]` | default `[]` when absent (A); `path` is a safe path; `kind` free string (`"photo"`, `"snip"` written by Jolt) (A); `addedAt` ISO |

## Reading

- Entries = every non-folder zip entry except `manifest.json`; `size` is the uncompressed size; `bytes` is filled by `readJolt` (the field is optional for other callers). Folder entries (names ending `/`) are not entries, but their names are checked and they count towards `maxEntries` (A). Stored and deflated entries both read.
- A zip with a `manifest.json` that parses as JSON **and** passes `ManifestSchema` is a .jolt: `manifest` is that, `manifest.json` is not an entry.
- Anything else is a **plain zip**: `kindOf` generic, a synthesised manifest that passes `ManifestSchema` (`formatVersion 1`, a fresh or fixed `id` (A), `title` = `opts.name` without its extension, default `"Untitled"`, `sourceDevice` any non-empty string, `created`/`modified` any valid ISO date, `version 1`, `items []`), and **every entry, `manifest.json` included when the zip had an invalid one**, is kept as it is. No layout folders are invented.
- Not a zip (empty, truncated, junk) -> `bad_zip`.
- `readJolt(zip([]))` (a valid empty zip) -> generic, no entries.

## Safety (readJolt, writeJolt, addEntries, mergeJolt all check; `bytes` in, nothing extracted to disk)

- Refused with `unsafe_path`: a `..` or `.` segment, a leading `/`, any `\`, a **`:` anywhere** (drive letters, NTFS streams `a/b:stream`; review r1, Planner-approved tighter rule, recorded for Grant), a NUL character, an empty segment (`a//b`), an empty name, and **any segment ending in a dot or a space** (`.. /x`, `a/. /x`, `x.`, `x `, `a /b`: Windows strips them, so `.. /x` would become `../x`). Allowed: names that only *contain* dots or spaces (`my..file.txt`, `..hidden`, `.env`, `a b/c (1).txt`), parentheses, non-ASCII.
- `duplicate_path`: the same path twice, or two paths equal ignoring case (A: Windows only), or an extra `manifest.json`.
- Zip bomb: the total **declared** uncompressed size over all entries is checked against `maxTotalBytes` from the central directory **before anything is inflated** (`too_large`), and the real inflated size is checked again while reading; the number of entries (folders included) over `maxEntries` is `too_many_entries`. Limits per call via `opts.limits`; `DEFAULT_LIMITS` otherwise. Exactly the cap is allowed.

## Writing

**Writer-side limits (review r1).** `writeJolt`, `addEntries` and `mergeJolt` take `limits?: Partial<Limits>` (in `opts`; `writeJolt`'s input object) and refuse with `too_large` / `too_many_entries` (count includes folders and `manifest.json`, total = uncompressed bytes of the entries) rather than return bytes that `readJolt` with the same limits would refuse.

`writeJolt`: validates the manifest (`bad_manifest`), every entry has `bytes` (`missing_bytes`), paths (above); `manifest.json` is written **first** (pretty or compact JSON, any), then the entries in the order given; an entry named `manifest.json` is `duplicate_path`; fixed zip timestamps so the same input gives the same bytes (A); deflate or store as the Coder likes. `readJolt(writeJolt(x))` returns the same manifest (deep equal, unknown keys kept) and the same entries byte for byte.

## `addEntries(bytes, files, { modified })`

- `bytes` must be a .jolt (a plain zip -> `not_jolt`; a generic .jolt is fine here, the app decides read-only). `modified` must be an ISO date (`bad_manifest`).
- Result: every old entry byte for byte, plus the new files; manifest = old manifest with `modified` = `opts.modified`, `version + 1`, every other field unchanged (`id`, `ownerApp`, `created`, `sourceDevice`, `title`, `sessionRef`, `primary`, unknown keys); for each new file whose path starts with `assets/`, one item appended in the order given: `{ path, kind? (only when given), title (default: the last path segment), addedAt: modified }`; files outside `assets/` get no item (A).
- A path already in the file (also ignoring case, also `manifest.json`) or twice in `files` -> `duplicate_path`, nothing written. The input bytes are never modified. The reader's limits apply.

## `mergeJolt(base, mine, theirs, { theirDevice })`

All three are .jolt bytes (`base` may be `undefined`); a plain zip on any side -> `not_jolt`; junk -> `bad_zip`; `mine` and `theirs` with different `manifest.id` -> `id_mismatch` (A); `theirDevice` empty, containing `/`, `\`, NUL, or `..` -> `bad_name`. A path **changed** on a side = absent in the base or different bytes from the base (no base: every path of a side is "added" on that side). Per path:

| mine | theirs | result |
| --- | --- | --- |
| changed | unchanged (equal to base) | mine's |
| unchanged | changed | theirs' |
| changed | changed, equal bytes | one file |
| changed | changed, different bytes | mine at the path, theirs beside it as `<dir>/<name> (<theirDevice>).<ext>` (no extension or a dotfile: `name (<theirDevice>)`; several dots: the last one is the extension), reported in `copies: [{ path, copyPath }]`; a taken copy name becomes `(<theirDevice> 2)`, `(<theirDevice> 3)`, ... |
| deleted | unchanged | gone (A) |
| deleted | changed | theirs' stays, no copy (A) |
| unchanged | deleted | gone (A); changed on mine and deleted on theirs: mine's stays |
| deleted | deleted | gone |
| added only on one side | | kept |

Manifest of the result (A): mine's manifest with `modified` = the later of the two, `version` = the higher of the two + 1, `items` = mine's items, then theirs' items whose path mine has no item for; a theirs copy gets an item copied from theirs' item for the original path with `path` = the copy path; items whose path is not an entry of the result are dropped. Entries of the result are written in path order (A). Inputs are not modified.

## `export(itemId, target, purpose)`

A stub (J-F3): `await jolt.export("i", "clipboard", "copy")` rejects or throws an `Error` whose message contains `not decided (J-F3)`. (`export` is a reserved word: define `exportItem` and `export { exportItem as export }`.)

## Purity (`test/purity.test.ts`)

`src/` exists with `index.ts`; every `src/` file's first line is `// SPDX-License-Identifier: Apache-2.0`; no `import`/`require` of `node:*` or a Node built-in or `electron`; imports are only `zod`, `fflate` or relative files that stay inside `src/` (nothing from `app/`, `products/`); no `Buffer`, `process.`, `__dirname`; `package.json` name, private, license, exactly the two dependencies at the versions above. Test and config files of the package also start with the Apache-2.0 SPDX line.

## Assumptions to confirm with Grant (A)

Manifest field shapes; `items[]` meaning; `version` bump; `formatVersion 1`; case-insensitive duplicates; limit values; deletion rules; `(pc-2 2)` copy numbering; unknown keys kept; invalid `manifest.json` reads as plain zip; `id_mismatch` on merge.
