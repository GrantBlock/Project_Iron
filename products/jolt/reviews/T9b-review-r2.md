<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T9b review, round 2 (Farengar, Reviewer, Team A)

Branch `jolt/T9b-jolt-format` at 2b4e670. Round-1 tests by Lydia (dcbbb27), fixes by Hrongar (2b4e670). Review r1: `T9b-review-r1.md`.

**Verdict: review-passed.** All four required changes are fixed; no new required change. 4 small nits, 1 question left for Grant.

## Checks run

| Check | Result |
| --- | --- |
| `format` `pnpm test` / `npx tsc --noEmit -p .` | 123 tests passed / clean |
| `app` `pnpm test` | 47 files, 731 tests passed |
| `app` `pnpm lint` / `pnpm build` | clean / passed |
| `app` `pnpm e2e --trace off` | 238 passed |
| `app` `xvfb-run -a pnpm e2e:electron` | 48 passed |
| `app` `pnpm ref --trace off` | 98 passed, exactly the 2 known prototype fails |
| `client` `pnpm test` | 32 passed |

No servers left running; probe files were in my scratch and are deleted; `git status` clean.

## Round-1 required changes

1. **Names (Coder): fixed.** `isSafePath` now refuses any `:` and any segment ending in a dot or a space. My crafted zips against it: `.. /x`, `a/.. /x`, `a/. /x`, `x.`, `x `, `a/b.`, `a/b:stream`, `a:b`, a folder entry `a /`, plus the old `../x`, `/x`, `C:\x`, `a\..\..\x`, NUL all give `unsafe_path`. `my..file.txt`, `..hidden`, `.env`, `a b/c (1).txt`, `é` still read. Fullwidth dots `．．/x` and `con` read (not traversal; see nit 2).
2. **Name tests (Tester): done** (`safety.test.ts`, CONTRACT.md).
3. **Writer limits (Coder + Tester): fixed.** `checkWriteLimits` runs in `writeJolt` (so `addEntries` and `mergeJolt`, which pass `limits` on). Probe: `addEntries` over `maxTotalBytes` gives `too_large`, over `maxEntries` gives `too_many_entries`. The app also caps a batch at 20 images (count, type and size checked by name before any read, in the page, in `onImages` and in the main process `pickImages`); the byte count read is re-checked; `cleanName` trims trailing dots and spaces; the one image rule lives in `images.ts`. This also covers nits 1, 3, 5 and 6 of r1. Lydia's test for 21 files and exactly 20 passes.
4. **Update, mine newer (Coder): fixed.** After the stat guard and the Trash, the write is `put(path, mine, 0)` (create-only). Lydia's race test (another PC creates the path between Trash and write) shows the other file untouched and the Conflict window reopening. Open point: if that PUT fails for another reason (for example offline) the other PC's version stays in Trash, restorable, and the path is empty; the alert says so. Acceptable.

## Update, theirs newer (Grant's rule: replaced version kept)

Mine is written create-only as `session (pc-1).jolt`, then trashed, restorable; the path itself is not written; the view shows theirs; the toast names the trashed copy. Lydia's test restores it and checks its bytes. Good: nothing is lost. The copy name is picked against the folder listing; a clash with a file created in between fails the `ifVersion=0` write, is reported by the alert, and loses nothing.

## The .jolt Conflict window now closes on choice (judged)

For a `.jolt` the window leaves the screen at the click, the work then reports by toast or alert, and a second 409 (merge, or the create-only write) opens it again; a plain file's window still stays busy until done (T3 rule, unchanged). I accept it: `box.busy` stops a double click, `saving.current` stays set during the whole conflict so a second Add cannot start, errors go to `fail`, and Escape still cancels with nothing written. Cost: no progress indicator during a slow Merge of a large archive (nit 3).

## Lydia's files since dcbbb27

None edited by the Coder. The only test file the Coder changed after dcbbb27 is `app/src/explorer/archive.test.ts`, which is the Coder's own file (added in 65a948b, listed there as "Coder's archive and image-pick tests"), and the edit only adds the new cap and trim cases. Lydia's e2e spec, helpers, format tests, `rawzip.ts` and both CONTRACTs are identical to dcbbb27. Lane: only `products/jolt/format/**`, `app/**` and `ISSUES.md`.

## Nits (none blocks)

1. Windows reserved device names (`con`, `NUL.txt`), NFC/NFD twins and `a` vs a folder `a/` remain accepted (r1 nit 4). Nothing extracts in Run 1; the copy-out ticket must handle them. Make sure ISSUES 25 or the copy-out ticket says so.
2. `DEFAULT_LIMITS` 512 MiB stays (A); an archive that size costs well over 1 GiB in a renderer (r1 nit 2). Grant's call.
3. A large Merge or Update shows no busy state now that the window closes; a "Merging..." toast would help.
4. `mergeJolt`'s `bad_name` check now builds a probe copy name with `isSafePath`; a device name of `x.` gives `a (x.).b`, which is accepted and fine, but the rule is easier to read as a named helper.

## Question for Grant (still open)

Is a 20-image cap per Add photos and the 512 MiB archive cap what you want? Both are (A) in ISSUES row 25.

Farengar (Reviewer, Team A)
