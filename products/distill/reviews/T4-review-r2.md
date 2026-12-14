<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T4 review, round 2 (Farengar, Reviewer Team A)

Scope: `git diff 1674bc5 HEAD` (Lydia's round-2 tests 35980dc, the Planner-approved trash assertion change 5dc017c, Hrongar's fixes a6e0e5d, Lydia's Planner-approved scope fix c39d4cf). Run in `products/distill/app`: `pnpm test` 481/481 (24 files), `pnpm lint` clean, `pnpm build` ok, `pnpm e2e --trace off` 133/133, `xvfb-run -a pnpm e2e:electron` 34/34. I did not re-run `pnpm ref`; I rely on Hrongar's and Lydia's 23 + 23. I read the whole diff (`transfer.ts`, `local.ts`, `types.ts`, `ipc.ts`, `workspace.ts`, `sidebar.ts`, `SidebarView.tsx`, both CSS files) and reproduced the round-1 defects with a throwaway Vitest file outside the tree (real Local store, fake Netting host; 8 cases, all behave as required; deleted, the tree is unchanged apart from this file).

## Verdict: PASS

Must-fix 1 and should-fix 2 to 6 are fixed, and the fixes hold under my own reproductions, not only under Lydia's tests. No data-loss, security or spec defect is left. Four nits below are for later tasks.

## Round 1 items, checked

1. **Must-fix 1, edit during transfer.** Reproduced three ways: (a) Local source written to "v2" after the first asset landed, `source: "purge"`; (b) a Shared source written after the first asset landed, `set-aside`; (c) a write slipped in between the final check and `delete`. All three reject `invalid` ("changed"), the source keeps the newer text and its `.assets/`, the Local trash and the host's live tree and trash list are empty. In (c) the trashed copy is compared with what was copied, the note is restored and the target rolled back. The source is read again in full (note, same file set, same bytes) before it leaves, so the round-1 loss (v2 gone, Local trash empty) cannot happen. Sidebar: `transferRefusal` shows "changed while it was being copied. Nothing was moved", no retarget.
2. **Should-fix 2, rollback.** A failing note `create` on a live host: nothing live on the host (`Pump.assets/a.png` ends under `.distill/transferred/<date>/rolled-back/<stamp>/`), `listTrash()` empty, the tree shows nothing, and a retry succeeds, ends with the note on the host and a restorable Local trash copy with `.assets/`. Host stopped after the first asset: source intact (the rollback is best effort, and the carry-on rule lets a later retry succeed). A stray target `.assets/` with other bytes: `exists` with the `.assets` folder named, the foreign file untouched, source intact. Notice reads "the attachments folder “X.assets” already exists … with other files".
3. **Should-fix 3, two tabs.** `answerRename` now flushes every tab of the note, renames, then `retarget`s all of them and calls the new `listener.moved` (Recent, Pinned, selected rekeyed). The e2e `t4-round2` covers it and passes.
4. **Should-fix 4, read-back and refusal.** The target note and every asset are read back and compared before the source leaves (a tampered read-back rejects `invalid`, source untouched, nothing live on the host, Local trash empty). A symlinked file, a symlinked folder, a symlinked `.assets` itself (`StoreError: symlink in path`) and folders 34 deep are all `bad-path` with zero `create` calls on the target. `Store.list(folder, {links:true})` only adds entries of a folder the store already guards: a symlink is reported by name with `link: true` and never followed; listing through it throws `symlink in path`. The flag is not in the IPC or preload (transfer runs in the main process), so the page cannot use it. `Shared.list` ignores the option.
5. **Should-fix 5, delete flush.** `deleteNote` flushes the open tab first and stops with a notice if it cannot be saved. Covered by the e2e.
6. **Should-fix 6, IPC move.** `distill:store:move` refuses a target not ending `.md` with `bad-path`; unit-tested.
7. **Nit (`.distill-originals.json`).** Written after the move now.

## Press-and-release drop (ISSUES 45)

It cannot move a note by a plain click or a selection: `press` is set on a primary-button mousedown on a draggable note row only, `pressedDrop` needs a mouseup on a folder row or library header at least 5 px from the press and no native drag in progress, and a window-level mouseup clears the press on any other release. A native drag clears it at `startDrag`, so the real drop does not run twice. A drop onto another scope still asks first (Cancel changes nothing); a same-library move refuses `exists` and never overwrites. Text selection is not a case: rows are draggable, so a selection drag does not start on them. See nit 1 for the residual risk.

## Test changes

- **5dc017c (ISSUES 43).** Tightened, not weakened: `toHaveLength(1)` became an exact two-path `toEqual` (day-checked), the Share copy's `.assets/pic.png` is now also byte-checked, Restore picks the row by `data-trash-path`, and the closing `toEqual([])` became an exact `toEqual` of the Projects copy. It follows the Planner (A) "Local source goes to the Local trash", still waiting for Grant (Question 1 below). Reverts if Grant picks purge.
- **c39d4cf (ISSUES 46).** Tightened: the old "no write/create to the old path at all" became exactly 1 before the `rename` op (the title save, which the T5 contract requires to land before the rename question) and 0 after, plus a `rename` op must exist and the old file must be gone. That checks the same thing (no resurrected file, no stale tab save) and is stricter about what happens after. Hrongar's reading of the contract is right. Accepted.
- Round-2 tests (35980dc) changed no existing assertion; `transfer.test.ts` only gained cases.

## CSS tokens

Acceptable. `--fs-micro`, `--radius-xs` and `--radius-pill` used here exist in the design system (`collide/design-system/tokens`); each replaces a literal of the same value (11px, 4px, 999px), so no visual change. The four new `shell.css` tokens (`--fs-badge` 9px, `--fs-flag` 10px, `--fs-brand` 15px, `--r-badge` 3px) are the design's own sizes in `LeftNav.dc.html` / `Main.dc.html` and have no design-system token; they are named and commented in `shell.css`. Fine for Run 1; if the design system later gets those sizes, swap them.

## Rules

No new dependency (package files unchanged), no YAML repair rule, no backwards-compatibility shim, SPDX header on the new files (`t4-round2.spec.ts` x2, `t4-transfer-r2.test.ts`, `t4-ipc-move.test.ts`), no secrets, real IPs or personal details in the diff.

## Nits (later tasks, none blocks)

1. **Press-and-release fallback is lenient.** A same-library drop needs no confirm, so a deliberate-looking but accidental 5 px+ slip from a note onto the neighbouring folder row moves it (undoable by moving back; never overwrites). And if a mouseup is never delivered (released outside the window with no capture), `pressed` stays set until the next mouseup, which could trigger a drop on a later mouseup over a folder. Chromium normally captures the release; if this ever shows, add a `pointerup` / `blur` clear or a time limit. Read from the code, not reproduced.
2. **Hidden files in `.assets/` are not copied.** `list` hides dotfiles, so `filesUnder` never sees them. After Share they stay in the Local trash copy (restorable), so nothing is lost today; if the source were ever purged at once (Question 1 "purge"), they would go. Decide with the answer to Question 1.
3. **Late re-read covers the note only.** The re-read of the copy that left compares the note's bytes, not the `.assets/` files; the full set (note, file list, bytes) is checked just before the source leaves, so the open window is a few milliseconds and only for an attachment. A tab cannot write attachments, so it is not reachable from the editor.
4. **Rolled-back files stay on the host.** `.distill/transferred/<date>/rolled-back/<stamp>/` keeps every rolled-back file (the host has no purge, ISSUES 22); hidden and harmless, T8 or the host's purge should clean it. Also carried over from round 1: `libraries()` probes every 4 s (ISSUES 42).

## Questions for Grant

1. After Share, the Local source goes to the **Local trash** (Planner (A), tests and code follow it; ISSUES 43, 44). Keep it, or purge at once? If purge, the tests in ISSUES 43 revert and nit 2 matters.
2. A note whose `.assets/` holds a symlink or goes deeper than 32 folders is **refused** (Planner (A) b, built). Keep it, or copy what can be copied and warn?
