<!-- SPDX-License-Identifier: Apache-2.0 -->
# @netting/jolt-format

The `.jolt` file format: reader, writer, manifest schema, three-way merge and the `export` stub. Shared by Jolt, Collide, Frag, the Netting Agent and Netting core. Apache-2.0. Runs in browsers, Electron and Node: dependencies `zod` and `fflate` only, no `node:` modules, no `Buffer`. Location in `products/jolt/format/` is Netting OPEN 5 (A).

Spec: `products/netting/README.md` ".jolt file format" (rev 3 itself is not in the repo); the exact behaviour is `test/CONTRACT.md` (Lydia). Choices marked (A) wait for Grant.

## Layout of a .jolt
A zip with `manifest.json` (written first), `content/`, `assets/` and optionally `preview/thumb.png`. A zip without a valid `manifest.json` is a **plain zip**: it reads as a generic archive with a synthesised manifest and all its entries as they are.

## API
```ts
import { readJolt, writeJolt, addEntries, mergeJolt, ManifestSchema, kindOf, DEFAULT_LIMITS, JoltFormatError } from "@netting/jolt-format";

const { manifest, entries } = readJolt(bytes, { name: "session.jolt" });   // entries: { path, size, bytes }
kindOf(manifest);                                                          // "app-session" (ownerApp collide|frag) | "generic"
const out = writeJolt({ manifest, entries });                              // deterministic bytes
const added = addEntries(bytes, [{ path: "assets/a.png", bytes: png, kind: "photo" }], { modified: new Date().toISOString() });
const { bytes: merged, copies } = mergeJolt(base, mine, theirs, { theirDevice: "pc-2" });   // clash: "name (pc-2).ext"
```
- `addEntries`: old entries byte for byte, `modified` set, `version + 1`, one `items[]` entry per new `assets/` file.
- `mergeJolt`: per path against the base; a file changed on both sides is kept twice (`name (<device>).ext`, then `(<device> 2)` …); a deletion wins over an unchanged file, a change wins over a deletion (A). Manifest: mine's, later `modified`, higher `version + 1`, items united by path.
- `readArchive(bytes, opts)`: `readJolt` plus `isJolt` (false for a plain zip read with a synthesised manifest), for callers that must tell a generic .jolt from a plain zip.
- `export(itemId, target, purpose)`: rejects with "not decided (J-F3)".

## Safety
Every call works on bytes in memory; nothing is extracted to disk. Refused whole, with `JoltFormatError.code`:
- `unsafe_path`: `..` or `.` segments, a leading `/`, `\`, any `:` (drive letters, NTFS streams), NUL, empty segments or names, and any segment ending in a dot or a space (Windows strips those, so `.. /x` would become `../x`) (folder entries too).
- `duplicate_path`: a path twice, two paths equal ignoring case (A: Windows), an extra `manifest.json`.
- The writers (`writeJolt` input `limits`, `addEntries` / `mergeJolt` `opts.limits`) refuse with `too_many_entries` / `too_large` what `readJolt` with the same limits would refuse (count includes `manifest.json`).
- `too_many_entries` / `too_large`: the entry count and the **declared** uncompressed sizes of the central directory are checked against the limits before anything is inflated; inflating is bounded again by the real output. `DEFAULT_LIMITS` = 10 000 entries, 512 MiB (A); per call with `opts.limits`.
- `bad_zip` (not a zip, zip64, encryption, a bad CRC or size), `bad_manifest`, `missing_bytes`, `not_jolt` (a plain zip given to `addEntries` / `mergeJolt`), `id_mismatch`, `bad_name`.

Rewriting (`addEntries`, `mergeJolt`) carries files only: empty folder entries of the old zip are not written again. Unknown manifest keys are kept, except `__proto__`, which `JSON.parse` + zod drop (the safe behaviour).

## Commands
`pnpm install`, `pnpm test`, `pnpm typecheck` (or `npx tsc --noEmit -p .`).
