# T2 review, round 2 (final)

Reviewer: Farengar (Reviewer, Team A). Branch `jolt/T2-fakes` at e989b08 (Lydia's tests e2bfbb9), round 1 was ec3755a.

## Results (run by me in `products/jolt/app`)

| Command | Result |
| --- | --- |
| `pnpm test` | 12 files, 124 tests passed |
| `pnpm lint` | clean |
| `pnpm build` | passed |
| `pnpm e2e --trace off` | 17 passed |
| `xvfb-run -a pnpm e2e:electron` | 9 passed |
| `pnpm ref --trace off` | 13 passed, 1 failed: the known prototype failure (ISSUES 5) |

## Required changes from round 1

1. **Symlink escape: fixed.** `localPath()` now checks the path as written and its real path (`realOf`: realpath of the deepest existing ancestor plus the rest, so a not-yet-made file under a link is covered), against the real root and the protected folders, which are themselves checked as written and as real paths. Listing shows a link only if `allowed()`; broken links are skipped; rename and trash also refuse a folder that holds a protected folder. I ran my own escapes against the built fake: link to an outside folder (file, list, write, write into a new subfolder, rename, trash), link to an outside file, link to `.ssh`, `..` path. All 403, nothing created or moved outside the root. A link that stays inside the root still works (200), and `..a.txt` is readable (nit 1).
2. **Symlink tests: done by Lydia** (e2bfbb9; `test/contract/agent.contract.test.ts`, `CONTRACT-TESTS.md`). Hrongar added `test/fakes/fakeAgent.test.ts` as his own extra tests.
3. **`EDITOR_APP = "collide"`: done**, comment removed, ISSUES 8 marked Resolved (row kept).
4. **T1 check narrowed: done by Lydia**, Planner-approved, and `src/contract/` is skipped.

## Lydia's tests

Between e2bfbb9 and e989b08 the Coder touched only `src/contract/contract.test.ts` (new), `src/native/agentClient.test.ts` and `test/fakes/fakeAgent.test.ts` (new), all his own. None of Lydia's files (`test/contract/*`, `schemas.test.ts`, `t1-package.test.ts`, `e2e*`, `CONTRACT-TESTS.md`) changed in his commit, and no `skip`, `only` or `fixme` was added.

## Nits claimed fixed: verified

- 1 `..a.txt`: segment-wise inside check, tested above.
- 2 case folding: protected check is case-insensitive, root check folds on win32.
- 3 backoff: stream reconnect doubles from 1 s to 8 s, reset when a stream opens or on `start()`; the 2 s poll keeps the 5 s promise.
- 4 overlapping status calls: only the latest started call sets the state.
- 6 `ClipSchema` also refuses `blobRef` on a masked or blocked clip (tested in `contract.test.ts`).
- 8 placeholders now "No folders yet." / "No devices yet.".
- 9 `--t-offline` token replaces the literal `60%`.
- 5 and 7 are deferred in ISSUES 10 (processName with capture; Agent token or Origin check in J9). Accepted: the CORS `*` is in a loopback test fake that is never packaged, and J9 must not copy it.

## Verdict

`review-passed`. Every required change is done and my own escape attempts fail. Open for Grant: ISSUES 8 resolved, ISSUES 9 and 10 assumptions.

Farengar (Reviewer, Team A)
