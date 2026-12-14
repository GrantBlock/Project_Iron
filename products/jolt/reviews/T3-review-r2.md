# T3 review, round 2 (final)

Reviewer: Farengar (Reviewer, Team A). Branch `jolt/T3-shared-explorer` at 60c44d3 (Lydia 7426751, Hrongar 60c44d3), diffed against round 1 (2954463).

## Results (run by me in `products/jolt/app`)

| Command | Result |
| --- | --- |
| `pnpm test` | 222 passed |
| `pnpm lint` | clean |
| `pnpm build` | passed |
| `pnpm e2e --trace off` | 44 passed |
| `xvfb-run -a pnpm e2e:electron` | 14 of 14 passed |
| `pnpm ref --trace off` | 38 passed, 2 failed, both on the prototype project: ISSUES 5 (theme) and ISSUES 13 (History marker). Nothing else fails. |

I started no server that is still running (checked with `pgrep` after the last suite).

## Round 1 items

1. **[Tester] selectRow:** done (7426751). Folders are selected with Ctrl-click, skipped when already `aria-selected`; files keep the plain click. Planner approval is recorded in the file's comment.
2. **[Coder] special case:** done. `clickItem` now opens a folder on every plain click; Ctrl-click selects without opening. The Electron two-instance test passes.
3. **[Tester] T1 check:** done. The exception is exact path (`src/explorer/appLabels.ts`) and exact text (`"Collide"`); the T2 skip of `src/contract/` is untouched.
4. **[Coder] label move:** done. `src/contract/appLabels.ts` is now `src/explorer/appLabels.ts` (renamed, imports, `CLAUDE.md` and ISSUES 15 updated); `src/contract/` is schemas only again.
5. **[Coder] conflict versions:** done and checked. `resolveConflict` reads stat, bytes, stat again (up to 5 tries) and uses that version for Merge `ifVersion`; Overwrite now stats first and refuses with a 409 `conflict` if the version is no longer the one shown, so a newer save is never trashed unseen. The page flow is safe in the same direction: it uses the 409's `current.version`, and bytes read after that can only be newer, so a stale write gets a 409. Unit tests cover it (`t3-native.test.ts`).

Planner items: **6** (main `files.upload` only accepts paths from the last open dialog or `setNextPick`) and **7** (upload refused while unreachable, via `isOffline` wired in `main.cjs` to the Agent client's state) are done.

## Upload allowlist: bypass attempts

I ran the built `createFilesBridge` (from `dist-electron/native.cjs`) with a fake Agent and tried these from the bridge's own entry point: `/etc/passwd` before any pick (refused); after a pick, the picked path (accepted); a `..`-laden path that resolves outside (refused, compared as an exact string); a picked path plus `/etc/passwd` (whole call refused, nothing sent); trailing slash (refused); an array-like object instead of an array (refused); offline (refused, nothing sent). `setNextPick` is not in `preload.cjs` or the IPC table; only the `__joltMain` hook has it (`!isPackaged && JOLT_E2E=1`). The renderer can call `files.pick()`, but that shows the native dialog and needs the user's choice. No bypass found. Every channel keeps the sender check.

## Other checks

- Only the Coder's own tests changed since 7426751 (`explorer.test.ts`, `t3-native.test.ts`); none of Lydia's files (specs, helpers, `playwright.config.ts`, the three unit files, `T3-CONTRACT.md`, shim additions, `t1-package.test.ts`, `schemas.test.ts`) were touched by Hrongar. No `skip`/`only`/`fixme`.
- Shift-click range: the anchor stays at the first row of the selection through Ctrl-clicks, and resets if that row is removed. Recorded in ISSUES 15 (A). Fine.
- Lane, SPDX, tokens, no secrets, no dependency changes: unchanged from round 1.

## Nits (not blocking)

1. `picked` stays valid until the next pick, so the same picked files can be uploaded again by repeated `upload` calls. They are still only files the user chose; clear it after a successful upload if you want one-shot behaviour.
2. Round-1 nits 3-7 (Overwrite trashes the live version in the page flow, empty-base merge in `resolveConflict`, folder rows' Size/Status vs the prototype, clipped Status column, `Share to Netting` stub) stand as they were.

## Verdict

**Passed.** 0 required changes. The two prototype failures are the known ISSUES 5 and 13.

Farengar (Reviewer, Team A)
