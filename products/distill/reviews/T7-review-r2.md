<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T7 review, round 2 (Farengar, Reviewer Team A)

Scope: `git diff 63c5a5b HEAD` on `distill/T7-search`: Lydia's round-2 tests a47972f and Hrongar's fixes e9da243 (answers to round-1 should-fix 1 to 5 and nits 1 and 7). I ran everything myself in `products/distill/app`, one suite at a time: `pnpm test` 941/941 (49 files); `pnpm lint` clean; `pnpm build` ok; `pnpm e2e --trace off` 277/277 twice (both exit 0); `xvfb-run -a pnpm e2e:electron` 71/71 (includes `[T7-r2-1]`, 49.6 s); `pnpm ref` 50 + 50. Throwaway probes (one Electron spec, one one-line edit of `sidebar.ts`) were deleted or reverted; `git status` is clean apart from this file.

## Verdict: PASS

No data-loss, security or spec defect. The start-up stall is fixed, the five round-1 should-fix items asked for in round 2 are done, and Lydia's round-2 tests only add (a47972f is 414 insertions, 0 deletions, no existing test line touched). A few small points are nits for later tasks.

## What I verified

1. **Start-up stall (should-fix 1) is fixed.** Electron, xvfb, `gen5000` library on disk, tree visible, no panel, a 10 ms in-page timer, a key press into Quick open every ~150 ms until the index reached 5,000 (three runs, my own probe over the whole build, not 45 s):
   - build to 5,000 notes: **6.4 s, 6.0 s, 4.4 s** (round 1: 273 s with the tree visible; Hrongar 5.2 to 5.5 s);
   - key press to painted: worst **64 to 86 ms**, median 46 to 63 ms (13 to 15 presses);
   - Lydia's test (`[T7-r2-1]`, 45 s of typing, then completion, then a title search) passes in the full Electron run.
   - One thing differs from Hrongar's figures: in 2 of 3 of my runs the 10 ms timer shows **one gap of 0.9 to 1.1 s** early in the build (none in the third; the page reported 2 to 12 long tasks, 0.1 to 0.7 s in all). It is a one-off (the first draw of the 4,000-row tree when its listing arrives), not the 1,700 stalls of 0.8 to 2.3 s over four minutes that I saw before. It can sit over Lydia's 500 ms gap limit on a slow machine, so `[T7-r2-1]` could turn flaky; see nit 1. No key press hit it.
2. **No stale UI or index after the build.** `AppIndex.emit` delays the told-to-listeners only while some library is `loading`; `load` sets `loading = false` before its final `emit`, which then takes the microtask path and `flush()` clears the 250 ms timer, so the end of a read is told at once. `SearchService.emitSoon` delays only while `!built`; `checkBuilt` ends with `emit()`, whose microtask runs `emitNow()` and clears the timer. Keys, clicks and every other `emitNow` are not delayed. After the build in my probe `state().index.notes` was 5000 and the tree showed 4,286 note rows. A note made, a note renamed and a note deleted by another program (after the build) showed in the tree within 0.4 to 0.6 s, and the new note's `#tag` appeared in the Tags list. A remote T8 change arrives through the same `onExternal` / `libraries` paths (below).
3. **The memoisation cannot miss a real change.** `LibraryList` re-renders when `sb.getVersion()` (`sv`) or `libs` changes; everything `Group`, `Tree` and the rows read is `sb` state (`folders`, `expandedSet`, `selected`, `editing`, `drag`, `dropTarget`, `menu`) or the `libs` entries, and every write to `sb.folders` is followed by `sb.emit()` (`relist`; rename, move, delete, create and `onExternal` all go through `emit`). `sync()` runs in the shell's render before the sidebar's, so an expansion it adds is drawn with the new `libs`. A T8 status change or note list changes `JSON.stringify(libraries)` in `Workspace.refreshLibraries`, so `libs` gets a new identity; an unchanged 4 s poll keeps the identity. `TagsListMemo` also depends on the link index's version `iv`, which `AppIndex` bumps for every note update, removal, move and list. Nit 2 notes that the JSON compare costs a little at 5,000 notes.
4. **Unreachable Local results (should-fix 3).** `unreachable()` is true only for `scope === "local" && !reachable`, so `offline` (Shared) and `unreachable` never overlap. Results and Quick open rows get `data-unreachable`, `unreachable-flag`; `openHit`, `openActive` and `chooseQuick` stop before `ws.open` and set `searchNotice` / `quickNotice` with the Sidebar's own wording (`unreachableText`, now shared). Notices are cleared by the next query, open and close. Covered by the two `[T7-r2-3]` Electron tests, which pass.
5. **Cache saves (should-fix 4).** Loads and saves run through one chain (`inTurn`, `then(step, step)`, a failed step never blocks the next). A save is skipped only if a later save has been asked (`mine !== lastSave`), and that later save is itself in the chain, so the newest asked text is the last one on disk (Lydia's 48 MB-first cases pass). Invalid arguments are refused by zod before `lastSave` moves. `load` removes `.index-*.tmp` (anchored `^\.index-.*\.tmp$`, top level of `search-index/` only, never `index.json`, errors ignored) before it reads only `index.json`, and, being in the chain, never removes the temp of a save in flight.
6. **Lazy match lines (should-fix 2).** `matches` and `matchCount` are getters over a memoised `matchLines`, so only hits the panel draws (the first 100), `openActive` (`matches[0]`) and anyone who spreads or JSONs a hit compute them. Output equals the eager version (coder test compares hit 250 and a JSON copy; the Search e2e and the 6,000-query engine tests I ran in round 1 still pass). The hit's `Entry` is replaced, not changed, on update, and the memo is dropped on any index change, so a late read cannot show other text.
7. **Dotted `İ`.** `originalRange` maps lower-cased offsets back to the original by code point; `quickOpen("stan")` on `İstanbul notes` gives `[1,5]`, which marks `stan`; strings whose lower case has the same length take the unchanged fast path.
8. **T4 rule 6 guards.** With `this.mem.selected = null` put back in the `Sidebar` constructor (my own throwaway edit, reverted, rebuilt for the Electron run): both browser tests ("selected note", "selected folder remembered per device") and the Electron restart test fail; without it they pass. (Careful: the Electron spec uses the built bundle, so it must be run through `pnpm e2e:electron` or after `pnpm build`.)
9. **Rules.** No new dependency (`package.json` untouched), SPDX in the new files, CSS uses tokens only, no secrets, real IPs, personal details or symlinks, no YAML repair, no compatibility code. Lane: `products/distill` only.
10. **The unexplained e2e exit.** I ran `pnpm e2e --trace off` twice (3.7 m and 3.6 m): 277 passed, exit 0 both times. I could not reproduce it. The only unusual output is the proxy refusing a Chromium download-host connection (`redirector.gvt1.com`), which does not fail a test. If it comes back, run once with `--reporter=list` and keep the log; a non-zero exit with every test green is often a worker teardown or an unhandled error after the last test.

## Must-fix

None.

## Nits (for later tasks, none blocks)

1. **One 0.9 to 1.1 s gap at first draw of a 4,000-row tree** (see 1 above), and `MAX_GAP_MS` 500 in `[T7-r2-1]` has no margin for it on a slower machine. The right fix is a windowed (virtual) tree, not another test change; Lydia could meanwhile measure the gap only after the first listing is drawn.
2. `JSON.stringify(next) !== JSON.stringify(this.libraries)` in `Workspace.refreshLibraries` runs every 4 s and serialises each library's `notes` list (5,000 paths, about a millisecond or two). Fine now; a cheaper comparison (counts and a status stamp) when the lists grow.
3. A save that was skipped as superseded is not retried if the later save then fails with an I/O error: the disk keeps the older text. Harmless for a cache that is rebuilt from the files, only worth knowing.
4. `isTemp` matches any `.index-*.tmp`, not only `.index-<pid>-<n>.tmp`; the folder is the app's own, so fine.
5. Round-1 nits 2 (bump `SEARCH_INDEX_VERSION` whenever `titleOf`, `collectTags` or `parseHeadings` change; say so in a doc), 3 (the contract line for path strength), 4 to 6 and 8 are unchanged, as Hrongar says; should-fix 6 (cache loaded on the main thread, plain-text copy of every note in `userData`) stays open and is a question for Grant, not for this task.

## Questions for Grant

1. The search cache is a plain-text copy of every note, Shared ones included, in this PC's `userData` (round 1, still true). Acceptable, or encrypted or excluded for Shared?
2. Is a one-off first-draw gap of about 1 s with a 5,000-note tree acceptable for v0.1, or should the tree get windowing before release?

Farengar
