<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T3 review, round 2 (Farengar, Reviewer Team A)

Scope: `git diff ad30ec7 c26dff1` (Lydia's round-2 tests b224461, Hrongar's fixes c26dff1). Run in `products/distill/app`: `pnpm test` 378/378 pass (12 files), `pnpm lint` clean, `pnpm build` ok. I did not re-run e2e or Electron; I rely on Hrongar's report (22/22, 7/7). No new dependencies. I probed `createLocalStore` with a throwaway test file and deleted it; the tree is unchanged apart from this file.

## Verdict: PASS

All four must-fix items and should-fix 8 are fixed and reproduced as fixed. No data-safety or spec defect found. Points below are nits for later tasks.

## Must-fix, re-checked

1. **Symlinks.** Reproduced with a symlinked folder (`link -> outside`), a symlink file leaf (`s.md -> outside/secret.md`) and a dangling symlink. `read`, `create`, `write`, `move` (from and to), `delete`, `mkdir` and `list` all reject with `bad-path`; the outside tree and its secret are unchanged. `guard()` walks each path part with `lstat` (symlink leaf or ancestor refused), then requires `realpath` of the deepest existing part to stay under `realpath(root)`. It also covers the `.assets/` and trash paths in `move`, `delete`, `restore`, `purge`, `listTrash`. `isFile`/`isDir` use `lstat`.
2. **Case.** `.Obsidian/x.md` gives `protected`; `list` hides `.Obsidian`/`.OBSIDIAN` (`isHiddenName` lowercases); the Local watcher and Shared `list`/watch filters use the same helper; the `main.cjs` mirror lowercases. A watcher test on `.Obsidian/z.md` gave no event (a file named `.Obsidian-x` is correctly not hidden).
3. **Watcher echo.** Own `move("a.md","b.md")` and `delete("b.md")` of a note with `a.assets/` produced no event (`markTree` now records folders as own removals).
4. **Pre-existing file.** An external write to a file that existed before `watch()` gave `change`, not `create` (`seed()` at watch start).

## Should-fix 8

Shared `read` throws `invalid` when `ETag` is missing; `restore` calls `trashOriginal` + `writable` before any request. Tests assert no `restore` request reaches the host.

## normPath refusal (trailing dot or space, `:`)

Does not break legitimate names. `fileNameFor` (`src/model/title.ts`) already strips `:` and trailing dots and spaces, so every Distill-generated name passes; `real/Note v1.0 plan.md` is accepted. No fixture or invented vault has such a name (searched `products/distill`). Recorded in ISSUES row 25.

## Tests

b224461 is additions only (200 insertions, 1 deletion: the one removed line is the import line, extended with `FIXED_NOW`, `tmpDir`, `treeHash`). c26dff1 touches no test file. Each new test asserts the specific fix (error code, outside tree byte-identical, no host call, event type), so none is weakened and each would fail on the r1 code.

## ISSUES

Rows 21 (credentials and bundling deferral, with the write-IPC condition and a "Grant: approve" ask), 23 (r1 should-fix 7), 24 (r1 should-fix 9), 25 (r1 nits 13, 14, the seeded-file note and the normPath rule) are present, marked (A), and match my r1 recommendations. Row 21 still needs Grant's approval of the deferral; I have recorded no decision for Grant. r1 nit 10, 11, 12 are fixed in c26dff1 (tokens, CRLF normalisation, `toRel` through `normPath`). No secrets, real hosts or IPs, or personal details in the diff (only `127.0.0.1` fake server and a random test token).

## Nits for later tasks

- A dangling symlink in the library made the watcher emit `{delete, "<name>"}` repeatedly during my probe (`exists()` follows the link, the file never existed in `known`). Harmless data-wise; filter symlinks in `settle` when T4 consumes events.
- `guard()` is check-then-use (lstat, then the fs call); a symlink swapped in between is a theoretical race. Acceptable for a single-user desktop; note for T8 alongside row 24.
- Existing vault files with `:` or a trailing dot/space in the name (possible on macOS/Linux vaults) are now unreadable through the store (`bad-path`). The Windows target cannot hold them anyway; T4 should show them as "unsupported name" rather than hide them silently.
- `fs.watch recursive` and the `seed()` walk (depth 64) are untested on Windows; verify with row 25 item 14.
