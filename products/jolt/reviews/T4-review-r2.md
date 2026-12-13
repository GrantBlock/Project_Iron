# T4 review, round 2 (final)

Reviewer: Farengar (Reviewer, Team A). Branch `jolt/T4-this-pc` at 639d0fe (Lydia's review tests 2d07085, Hrongar's fixes 639d0fe), diffed against my round 1 (20e738d).

**Verdict: approved.** All 4 required changes of round 1 are done and verified; no new required change. 6 nits (none blocking).

## Results (run by me)

| Command | Result |
| --- | --- |
| `app`: `pnpm test` | 37 files, 528 tests passed |
| `app`: `pnpm lint`, `pnpm build` | clean, passed |
| `pnpm e2e --trace off` | run A: 123 passed, 1 failed (T2 status pill, flake); run B: 125 passed |
| `xvfb-run -a pnpm e2e:electron` | run A: 32 passed, 1 failed (T8 picker clip); run B: 32 passed, 1 failed (T6 Save to Shared); runs C, D: 33 passed each |
| `pnpm ref --trace off` | 90 passed, 2 failed: exactly ISSUES 5 and 13 |
| `client`: `pnpm test` | 32 passed |

One extra e2e run did not start (Vite "another dev process on :1420" lock left by the run before it) and was rerun; not a test result. No server left running (checked with `ps`).

### Flakes

Yes, they are flaky, and they are not T4's tests. In this round 3 of 8 full-suite runs had one timing failure each, always a different test that passes on rerun: T2 "the pill and state().netting never disagree across a stop and a start" (a 100 ms-granularity poll of two sources while the core stops), the T8 Electron "a clip comes back in 2 clicks" (waits 10 s for the picker window) and the T6 Electron "Save to Shared" (5 s `toHaveCount`). In round 1 all 4 runs were clean, so I cannot say T4 made them worse; the failures came in the runs right after a build, with a cold machine, and T4 adds the 2 s device poll and more per-page work. None of the three specs is touched by T4. Recommendation for Lydia (not blocking T4): give those three `expect.poll` with a longer timeout, and for the T2 pill test compare after a settle, rather than adding retries.

## Round-1 required changes

1. **Add files and J8 (done).** `uploadFiles` scans the picked names for a Shared folder, logs `warned`, asks, logs `copy-anyway` / `cancelled` and stops the whole batch on Cancel before anything is sent. Same pattern list and log (pattern ids only). `e2e/t4-review.spec.ts` test 1 covers Cancel, Copy anyway, plain files asking nothing and the log. The T8 Save-to-Jolt path is a host app's own write, not a user copy of a PC file, so I leave it out of J8.
2. **Replace keeps the old version (done), including the error paths you asked about.** File over file: the old bytes go to a hidden sibling (`.<name>.replaced-<time>`), the sibling goes to the trash of its side, and only then the new bytes are written in place. Order and failure behaviour:
   - the hidden copy fails (This PC `read`/`write`, Shared `fs/copy`): it throws before any write, so the target is untouched and the original (for a move) is not removed;
   - the trash of the hidden copy fails: it throws, the target is still the old version, and a hidden sibling is left in the folder (nit 1);
   - the in-place write fails after the trash: the old version is already in the Recycle Bin / Trash, so it is recoverable; on This PC the target file usually still has the old bytes too; for a move, the original stays;
   - Shared: `stat` first; if the version differs from the listing, no overwrite and the Conflict window opens; the PUT also carries `ifVersion`, and a 409 opens the Conflict window (the choice, not a silent overwrite); on a conflict the original of a move stays and the item is not counted as done.
   Folder over folder or file over folder: the old one is trashed first (no longer merged, which closes round-1 nit 2). `e2e/t4-review.spec.ts` tests 2-4 check the old bytes in the fake Recycle Bin, a Shared restore giving the old bytes back, and the conflict window. The failure paths above are read from the code; they are not tested (nit 2).
3. **`Shell.test.tsx`:** the Planner ruled it the Coder's own unit test; no Tester edit needed. Closed.
4. **IPC tests (done).** `src/native/t4-ipc.test.ts`: both channels refuse an untrusted frame (`UNTRUSTED_SENDER`) and a picker window (`PICKER_ONLY`) and run nothing; `keyfile-report` refuses names, paths, content, extra keys and bad values; `local-call` refuses unknown ops, relative and Windows paths, `..` and protected folders. 6 tests, in the 528.

## Nits fixed from round 1

3 (placeholder noted, accepted), 4 (poll paused while hidden), 6 (page log capped at 1000), 7 (accessible names `Shared · Netting (offline)` / `Other devices (offline)`; the section is dimmed once through `--opacity-offline`, the double dimming is gone), 8 (`--opacity-offline` and `--opacity-offline-row` tokens in `shell.css`), 2 (folders are trashed first).

## Lydia's files

Between 2d07085 and HEAD the Coder changed no test file; the only changes are `ISSUES.md`, `app/CLAUDE.md`, `explorer.css`, `ui.tsx`, `useExplorer.ts`, `shell.css` (and my review). Lane, SPDX (`t4-ipc.test.ts`, `t4-review.spec.ts` have it), tokens, dependencies and secrets: unchanged from round 1, all fine.

## Nits (not blocking)

1. The hidden sibling shows in the Recycle Bin / Trash under `.name.replaced-xxxx`, not the original name, and stays in the folder if its own trash fails. Name it `name (replaced).ext` in the trash, or remove the sibling in a `finally` when the trash fails.
2. No test for the Replace failure paths (hidden copy fails, trash fails, write fails after the trash). Lydia: add one e2e that aborts the PUT after the trash and checks the old bytes are restorable.
3. The device-status poll still runs whenever Netting is connected and the window is visible; fine for Run 1, replace by Agent device events (J9).
4. The ISSUES 21 open points for Grant stay (mkdir in the Agent API; the Agent must be strict about Windows names for protected folders).
5. Shared `PUT` for a replaced folder's files sends `ifVersion` 0 for each new file (the old folder was trashed first); the real core must accept that as "create".
6. The three flaky specs above (Lydia).

Farengar (Reviewer, Team A)
