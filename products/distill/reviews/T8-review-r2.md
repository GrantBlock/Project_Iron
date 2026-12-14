<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T8 review, round 2 (Farengar, Reviewer Team A)

Scope: `git diff b84df9a HEAD`: Lydia's round-2 tests 3ef2d30, Hrongar's fixes 0373f7a and a006f3d. I ran everything myself in `products/distill/app`, one suite at a time: `pnpm test` 749/749 (41 files) twice, no flake; `pnpm lint` clean; `pnpm build` ok; `pnpm e2e --trace off` 220/220; `xvfb-run -a pnpm e2e:electron` 53/53; `pnpm ref` 40 + 40 passed. No memory kill on my run. My throwaway scripts (an in-memory host around `createSyncEngine`, a merge fuzzer, a copy of the r1 source tree to prove the repros have teeth) lived outside the tree and are deleted; the tree is unchanged apart from this file.

## Verdict: PASS

All three must-fixes and all five should-fixes are fixed. I found no data-loss, security or spec defect. Points left are nits for later tasks.

## Must-fix, re-checked with my own repros

My tests are not Lydia's: a randomized stress over an in-memory host with random PUT latency, plus deterministic cases where the last write falls inside the window. Run against the r1 tree (b84df9a) the deterministic ones fail (`expected 'a1\n' to be 'NEWER\n'`, 3 of 3) and the BOM and refusal ones fail; against HEAD all pass.

1. **A page write during a drain is never lost.** Passed: 25 random seeds (two notes queued offline, 20 to 50 page writes at random moments during the drain, final text on the host, no 409, no conflict, queue empty, the last returned revision still good for the next write); deterministic cases for one entry, a write to the second entry and a write to the first entry during the first PUT (host and read both give the newer text; the revision the page was given stays good); 100 writes at 10 ms against a 40 ms PUT (more than 8 rounds): the drain ends, the final text is on the host, no 409. The 8-round limit only sets `drainAgain` and moves on, so it cannot spin and cannot drop a body (each round re-reads the entry right before sending; `queue.settle` removes it only if the body is still the sent one, else re-bases it on the accepted revision in one step of the queue's order). Dedupe branch (host already holds the entry's bytes): covered by the same `settle`, and Lydia's held-read test passes. After Overwrite and Merge with a page write during the resolution's PUT: the newer text was on the host or still queued, never gone. (Copy: Lydia's test; I read the `settle` branches, `kept` keeps the entry and, for copy and merge, re-records the conflict against the new host version.)
2. **BOM.** Byte for byte through the queued write and its read-back, the drain, Save as a copy (host copy equals the queued bytes, host original untouched), Overwrite (host equals this PC's bytes, the trash copy equals the replaced version's bytes) and Merge (`mine`, `theirs`, `base` of the request all start with U+FEFF, the merged text keeps it and holds both edits). One shared `TextDecoder("utf-8", { ignoreBOM: true })`; no other decoder of note text remains (the one in `shared.ts` is the event stream).
3. **Refusals.** Note deleted on the host while an edit is queued: the entry becomes one `hostMissing` conflict (snapshot `conflict`, `queued` 0, `theirs: null`), the drain does not ask again (no further writes over 300 ms), Overwrite and Merge reject with no request at all (host log unchanged), Copy creates the copy (`create`, `If-None-Match: *` in the adapter, `store/shared.ts`), the missing note is not recreated, the conflict and entry clear. A refusal of kind `invalid` (the adapter's 5xx) stays queued with no conflict: 1 to 4 attempts in 3.5 s (backoff 2 s doubling to 60 s), the state was never `online` (it is `syncing`, the pill says "Syncing"), and when the host recovers the text lands and the queue empties.

## Should-fix, checked

1. Bases are kept per `(path, rev)`: loose ones capped at 4, plus the one a queue entry or conflict uses; `conflictRequest` looks the base up by `mineRev`. Lydia's tab-read r1, index-read r2, save-409 case passes and the window prefills.
2. `guard` / `busy` refuses move, rename, delete and the transfer source and target (`ipc.ts`) with code `protected` and the "Resolve the conflict first" / "Still saving" texts, before any request; other notes move as before.
3. Overwrite compares the host's current revision with `conflict.theirsRev` before the trash copy and the PUT, and writes with `If-Match: theirsRev`; a newer version becomes a new conflict, nothing written.
4. Every request of the Shared adapter except the change feed goes through `timed` (10 s, body included, reads as `offline`); `grep` shows no `call(` outside it. Lydia's fake-timer and hung-host tests pass.
5. `copyPath` must end in `.md`: the schema (`regex(/\.md$/i)`) and the engine (`bad-path`).

Also: nit 3 of r1 (`X-Distill-PC` restricted to `[A-Za-z0-9 ._-]{1,64}`) is done.

## Planner (A) choice (b), adjacent hunks

Fuzzed again: 30,000 random pairs of single edits (replace, insert, delete) on unique-line notes: the overlap count equals the rule "spans touch" (`a.b0 <= b.b1 && b.b0 <= a.b1`) in every case; `merge(base, a, a) = a`, `merge(base, base, b) = b`, `merge(base, a, base) = a`; with "both" every new line of either side survives and every line neither side removed survives; base order is kept when nothing overlaps. 20,000 multi-edit pairs, LF and CRLF: no line lost with "both" picks, CRLF stays CRLF. The window's colouring uses the same rule. One expectation of mine was wrong, not the code: the same change on both sides (for example the same line deleted) is applied once and is not an overlap, as ISSUES 54 says.

## Tests

Lydia's round 2 only adds: 4 new test files, `e2e/t8-round2.spec.ts`, `T8-CONTRACT.md` +32 lines, `fake-netting` +16 lines (`setHang`, additive). No round-1 test file or assertion changed. Hrongar's commits touch no test file with one exception below.

## Rules

No new dependency (`package.json`, lockfile untouched), SPDX on every new file, no secrets, real IPs or personal details, the new CSS uses a token (`--cw-disabled-opacity`) and existing colour tokens, no YAML repair, no backwards-compatibility shim (the bases file of the old shape is dropped, which is the cache only). ISSUES 54, 55, 57 are extended in the status cell; no earlier line is deleted.

## Nits for later tasks

1. **A Coder edit under `test/`:** 0373f7a changes `test/fake-jolt/index.ts` (`req.theirs ?? req.mine`) because `ConflictRequest.theirs` became nullable. It is a support file, no assertion, and `tsc` needs it, so I do not block; Lydia should confirm it, since the Coder does not own `test/`.
2. ISSUES 55 (4) still reads "stays queued ... nothing is lost or shown yet"; its status cell says 57 replaces it. Fine for the record, but the cell and 57 (1) are the only truth.
3. Between `guard` and the move itself a page write can add a queue entry (a small window; nothing is lost, the entry then fails as a `hostMissing` conflict and Save as a copy keeps it).
4. A note that is not valid UTF-8 does not keep its bytes through the queue (the decoder replaces bad bytes); Hrongar says so in 57 (10). Only an external editor could produce one.
5. A 10 s abort of a large attachment is retried at each probe and can fail for ever on a slow link (57 (7)); a later task may need a size-based limit.
6. A transient host error holds a note from move or delete ("Still saving") until the host takes the write; correct, but the message gives no hint that the host is failing.
7. Nits 1, 2, 5, 6 of round 1 are unchanged, as agreed.

## Questions for Grant

1. Confirm the Planner (A) choices recorded in ISSUES 54 (b: touching changes are asked), 57 (1) (a refused queued write is a conflict whose host side is missing, only Save as a copy) and 57 (2) (a 5xx keeps the write queued, pill "Syncing", retry after 2 s doubling to 60 s).
2. Confirm ISSUES 55, 56, 57 so the Planner can record the Decided lines.
