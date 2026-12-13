<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T9b review, round 1 (Farengar, Reviewer, Team A)

Branch `jolt/T9b-jolt-format` at 65a948b, diff against `origin/jolt/run`. Tests by Lydia (c7008a2), build by Hrongar (b60f75b, 1823b08, 65a948b).

**Verdict: changes requested** (3 required changes, 9 nits, 2 questions for Grant).

## Checks run

| Check | Result |
| --- | --- |
| `format` `pnpm test` | 6 files, 111 tests passed |
| `format` `npx tsc --noEmit -p .` | clean |
| `app` `pnpm test` | 47 files, 730 tests passed |
| `app` `pnpm lint` / `pnpm build` | clean / passed |
| `app` `pnpm e2e --trace off` | 236 passed |
| `app` `xvfb-run -a pnpm e2e:electron` | 48 passed |
| `app` `pnpm ref --trace off` | 98 passed, exactly the 2 known prototype fails (t1-frame default theme; t3-explorer pinned marker) |
| `client` `pnpm test` | 32 passed |

Servers: none left running. My probe zips lived only in my scratch directory (a vitest file importing `format/src` and the tests' `rawzip`); deleted. `git status` clean.

## Ticket, contracts, lane

- All five acceptance lines are covered by passing tests (fixture opens and lists `content/` `assets/`; photo in the zip after save, re-read from the fake core; plain zip generic; Update and Merge on a forced 409; Apache-2.0 and no `app/` import in `format/`).
- Lydia's files (all of c7008a2: both CONTRACTs, the six format tests, `rawzip.ts`, both e2e specs and helpers, package.json, lockfile, tsconfig, vitest config) are byte-identical at HEAD. No test was weakened.
- Lane: only `products/jolt/format/**`, `products/jolt/app/**`, `ISSUES.md` row 25 and `PLAN.md` (the fflate record, which T9b's ticket asks for). Nothing under `client/`, `clip-filter/`, the read-only products or `design/`.
- SPDX: every new source, test and config file under `format/` is `Apache-2.0`, every new file under `app/` is `AGPL-3.0-only`.
- Imports of `format/src`: only `zod`, `fflate` and own files; no `node:`, no `Buffer`/`process`, nothing from `app/` (`purity.test.ts` passes and I read every file). `package.json` has exactly the two dependencies; `fflate ^0.8.2` and `zod ^4.6.7` are on Collide's list (`products/collide/app/package.json` lines 34 and 43) and recorded in PLAN.md. The app reaches `fflate` through `../format/node_modules` (documented in PLAN.md and `app/CLAUDE.md`).
- Design tokens only (`.anote` uses `--space-*`, `--sunk`, `--t2`, `--fs-xs`); synthetic data only.

## Security probes (my own zips, `readJolt` unless noted)

| Probe | Result |
| --- | --- |
| `../x`, `/x`, `C:\x`, `C:/x`, `a\..\..\x`, `a/../../x`, `..`, `.`, `a//b`, NUL in name, `../ x` | `unsafe_path` |
| `a:b` (a colon in a first segment that is a single letter plus `:`) | `unsafe_path` |
| Fullwidth dots `．．/x` | OK (not `..`; harmless) |
| `.. /x`, `a/.. /x`, `a/. /x`, `x.`, `x `, `a/b.` (trailing space or dot) | **OK: accepted** (finding 1) |
| `a/b:stream`, `con`, `NUL.txt` | **OK: accepted** (finding 1, nit 4) |
| `%2e%2e/x`, control characters, U+202E | accepted; harmless in memory, shown as text |
| Case duplicates (`a/B.txt` vs `A/b.TXT`), extra `manifest.json` in other case | `duplicate_path` |
| NFC vs NFD `é`, `a` vs `a.`, file `a` plus `a/b`, repeated `a/` folder entries | accepted (nit 4) |
| 200 MiB real inflate under a declared size of 10 | `too_large` in 9 ms, about 4 MB of RSS: the inflate stops at the declared size |
| Declared 4 GB - 2 and 600 MB (tiny data) | `too_large` before any inflate |
| 20 000 entries; 10 001 folder entries; 10 000 entries | `too_many_entries`; `too_many_entries`; OK in 78 ms |
| A zip inside `content/` | listed as bytes only; its inner `../evil` is never read |
| `manifest.json` with `__proto__` and `constructor.prototype` keys | `Object.prototype` untouched after read, `addEntries` and `mergeJolt`; the `__proto__` key is dropped, an own `constructor` key is kept as plain data |
| Manifest with 200 000-deep nested array in an unknown key; a 100 MB manifest; 200 000 items | read in 1.6 s, 1.5 s and 0.2 s with no crash (a deeper `JSON.parse` failure would fall back to a plain zip) |
| Manifest with an unsafe `items[].path` or `primary`, `ownerApp` other than collide/frag, `formatVersion` 2 | not a .jolt: reads as a plain zip, read-only |
| Manifest `title` `<img src=x onerror=...>` | kept as a string; the app renders names and titles only as React text. `grep` finds no `dangerouslySetInnerHTML`, `innerHTML`, `srcDoc` or iframe in `src/`; archive images show only in an `<img>` from a blob URL (SVG cannot be added by Add photos; one inside a zip shows in `<img>`, where scripts do not run) |

Image picks: `pickImages` only runs from the native dialog or the E2E `setNextPick` hook (`JOLT_E2E` only, as before); it sets `picked` to an empty set, so an image pick can never authorise an upload; names are checked by extension, `isFile`, and the 50 MB cap by `statSync` before the read; Electron's filter matches. Good.

## Required changes

1. **[Coder] Windows-unsafe entry names pass `isSafePath`.** A segment that ends in a space or a dot (`.. /x`, `a/.. /x`, `x.`, `a/b.`) is accepted, and Windows (Jolt's only target) strips trailing dots and spaces when it creates a file, so `.. /x` becomes `../x` the day anything extracts or copies an entry out ("copying out comes later", ISSUES 25). `:` after the first segment (`a/b:stream`, an NTFS alternate data stream) is accepted too. Nothing is written to disk in Run 1, so nothing is exploitable today, but this is the one place the package promises to stop zip-slip and it should stop it for the platform it ships on. Refuse, in `isSafePath` in `format/src/paths.ts`: any segment ending in `.` or a space (a lone `.`/`..` already refused), and any `:` anywhere. Keep `my..file.txt`, `..hidden`, `.env`, spaces inside, parentheses and non-ASCII allowed (the contract's allow list). Also make `pathKey` treat `a` and `a.` / `a ` as the same, or leave that to nit 4. This tightens the CONTRACT's allow list a little (names with a trailing dot or space are no longer allowed), so Grant should see it in ISSUES row 25.
2. **[Tester] Tests for 1.** Lydia adds to `format/test/safety.test.ts` (and CONTRACT.md): `unsafe_path` for `.. /x`, `a/.. /x`, `x.`, `x `, `a/b:stream`; allowed stays for `my..file.txt`, `..hidden`, `.env`, `a b/c (1).txt`.
3. **[Coder] `addEntries`, `writeJolt` and `mergeJolt` write archives that their own reader refuses.** The reader enforces `maxEntries` and `maxTotalBytes`, but the writers do not. Probe: a .jolt plus one 2000-byte file with `limits: { maxTotalBytes: 1000 }` is returned, and `readJolt` of it with the same limit throws `too_large`; 50 added files with `maxEntries: 10` likewise (`too_many_entries`). With the defaults this is reachable in the app: Add photos takes up to 100 files of 50 MB (5 GB), `addToArchive` has no total cap, the PUT succeeds, then `withBytes` → `openArchiveBytes` throws inside the same `try`, so the user sees an error after a successful save and the core now holds a session Jolt cannot open again. Fix: `addEntries`, `writeJolt` and `mergeJolt` check the result against the limits (count including folders and `manifest.json`, total uncompressed bytes) before returning, with `too_large` / `too_many_entries`, and the app checks the batch total before any PUT. Add a test for the writer side (Tester, `addEntries.test.ts` and `merge.test.ts`): the tests only check the reader side today.
4. **[Coder] Update, "mine is newer": the write after the Trash has no `ifVersion`.** `joltConflict` does `api.stat` (version check), `api.trash(a.path)`, then `api.put(a.path, mine)` with no `ifVersion`. Between the Trash and the PUT another PC may create a new file at that path, and this PUT overwrites it with nothing kept. The lead check, "`ifVersion` on every save", is not met on this one. The contract says "written as a new file", so the right guard is a create-only write: if the core/fake accepts `ifVersion` for an absent path or has an `ifNone`-style rule, use it; if not, re-`stat` immediately before the PUT and refuse (alert, nothing written) when the path exists again, and add that gap to ISSUES row 25 for Grant (a real core needs a create-only PUT). The Trash step itself is guarded by the stat; keep that.

## Nits

1. Add photos in the browser build: `onImages` reads every selected file with `arrayBuffer()` before the 50 MB check in `addToArchive`, and has no count cap (Electron caps at 100). A 2 GB pick is read into memory and then refused. Check `f.size` and the count before reading, and catch a failed read.
2. `DEFAULT_LIMITS` is 512 MiB. The app holds the archive bytes, the inflated `files` map and the merge inputs at once, so a 512 MiB archive costs well over 1 GiB in a renderer. A lower default (256 MiB, or 128) is safer; ISSUES row 25 already marks it (A), so this is Grant's call.
3. `mergeJolt` accepts a device name with `:`, trailing space or dot, or a bidi control (`pc 2 ` gives `a (pc 2 ).txt`). Once finding 1 is fixed, such a copy name would fail `writeJolt`'s own `checkPath` with `unsafe_path`, not `bad_name`; reuse `isSafePath` on the built copy name inside `bad_name` handling so the app's `other PC` fallback applies.
4. Windows name equivalence beyond ASCII case: NFC and NFD of one name (`é`), `a` vs `a.`, and a file `a` next to a folder `a/b` are all accepted as separate entries. The listing copes, but copy-out (later ticket) must treat them as clashes. Reserved device names (`con`, `NUL.txt`) are accepted too. Record in ISSUES for the copy-out ticket; not needed now.
5. `cleanName` (app) replaces `:` and control characters but does not trim trailing dots, and `isImageName` / `files.ts` `isImagePath` are two copies of one rule (`dot > 0` in one, `extensionOf` in the other). Share one.
6. `files.ts` `pickImages`: `statSync` then `readOne` is a check-then-read race on size (a file that grows after the check). `readOne` checks `MAX_PUT_BYTES` (512 MB), not 50 MB; `addToArchive` re-checks 50 MB, so no harm, but check the bytes read in `pickImages` too.
7. `writeJolt` drops empty folder entries when a .jolt is rewritten by `addEntries` / `mergeJolt` (only files are carried). Harmless for sessions (the layout folders are always shown); mention it in the format README.
8. A manifest `__proto__` key is silently dropped while `constructor` is kept: "unknown keys are kept" is true except for `__proto__`. Say so in the README (it is the safe behaviour).
9. After a refused hostile archive the alert text is generic per code; good. The Update toast "Your change was not saved" is a statement that the user's photos are gone: consider naming them ("2 photos were not added").

## Judgement of ISSUES row 25 (A) choices

- Limits 10 000 entries / 512 MiB: acceptable; see nit 2 (lower the size). Entry and declared-size checks before any inflate, then a bounded inflate in 1 KiB slices that stops at the declared size, are exactly right and my probes confirm them.
- bad CRC, size mismatch, zip64 and encrypted entries refused as `bad_zip`: accept.
- Synthesised plain-zip manifest (`zip-<crc32>`, `unknown`, entry times): accept. `readArchive` / `isJolt` extra export: accept (needed to tell a generic .jolt from a plain zip).
- `mergeJolt` copy naming in path order, tie keeps mine's `modified`: accept.
- A `.jolt` row opens on a Name-cell click or double-click, a `.jolt` inside an archive only selects, root hides `manifest.json`, Copy / Cut / drag refused with the read-only note, 512 MB open cap, 4 open archives for Back/Forward: accept.
- Image types by extension, 50 MB each, `cleanName`: accept with nit 5.
- Update compares `manifest.modified` and a tie keeps theirs: accept; the "mine newer" branch needs finding 4. The "theirs newer" branch discards my change with no copy anywhere, so the ticket's "replaced version kept in history/Trash" holds only for their side. Question for Grant below.
- Merge falling back to `(other PC)` on `bad_name`, re-opening the window on a second 409, Cancel leaving the page at the version read: accept.

## Questions for Grant

1. Update when the other PC's version is newer drops the photos or snips the user just added (the contract's choice, no history store in the fake). Should Update instead save my version beside theirs (a `name (this PC).jolt` copy) so nothing is lost until the core has a version history?
2. Finding 1 refuses names that end in a dot or a space. OK to tighten the contract's allow list this way?

Farengar (Reviewer, Team A)
