<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T14 review, round 2 (Farengar, Reviewer Team A)

Scope: `git diff fae1785 HEAD`: Lydia's round-2 tests `f583ea1` and Hrongar's fixes `f3e99c3` (20 files). Run by me in `products/distill/app`, one suite at a time: `pnpm test` 1064/1064 (58 files); `pnpm lint` clean; `pnpm build` ok; `pnpm e2e --trace off` 331/331; `xvfb-run -a pnpm e2e:electron` 80/80; `pnpm ref` three times, 61 + 61 each time (no `[design] t4-sidebar.spec.ts:113` failure in those three, nor in six more design-only runs; I reproduced it under load, see below). No new dependency (`package.json` and the lockfile are untouched), SPDX on every added file, no secrets, real IPs or personal details. My throwaway scripts (a Vitest file over the store and both credential stores, a Playwright Electron script) lived outside the tree and are deleted; the tree is unchanged apart from this file.

## Verdict: PASS

Both must-fixes are fixed and I could not break either with my round-1 repros. Every should-fix is fixed. The key never reached a file, reply, state, DOM or log on any path, read-only mode included. What is left is nits for later tasks, plus one ruling and one test-side flake for the Planner.

## Test integrity

- **Lydia's `f583ea1`** adds three spec/test files and edits only `test/T14-CONTRACT.md` and `ISSUES.md` (docs). No existing test or assertion changed.
- **Hrongar's `f3e99c3`** edits no test. It adds one new unit file, `src/settings/controller.test.ts` (new, not an edit). `git diff --name-status f583ea1 f3e99c3` shows no `M` on any `test/`, `e2e/`, `e2e-electron/` or `reference/specs/` file.

## Must-fix 1: read-only settings (fixed)

Reproduced my round-1 repros:
- **Store.** A valid `settings.json` (font size 22) whose read fails (EACCES-style error injected, and EISDIR for real): `load` answers the defaults and the notice "... nothing is saved until the file can be read."; the next `save` (with a new key and a theme) is refused on `settings` ("settings.json could not be read, so nothing was saved ..."), the file is **byte-identical**, no temp file, no `settings.bad.json`, and the credential store got **no call** (neither `set` nor `delete`). A later load that reads the file lifts it, returns font size 22, and a Save then works (one `set`). The error text carried a key in my injected read error: it never reached the reply.
- **Electron (real app).** `settings.json` made a directory: `state().settingsNotice` says "Settings could not be read (EISDIR), so the defaults are shown and nothing is saved until the file can be read."; a Save sent straight through `window.distill.settings.save` with a key and a theme answers `{ok:false, errors:[{field:"settings", ...}]}`; the path is still a directory; no file in the app home holds the key.
- **Page.** `SettingsController` goes read-only on a refused, unanswered (4 s) or notice-tagged load; `save()` returns the refusal without calling the platform; `setTheme` while read-only changes the session only (no save, no `localStorage` mirror) and says so; retries at 3, 6, 12 s then every 15 s, each waiting 4 s for its answer, only the newest answer schedules the next, the last answer wins; a good load replaces `saved`, bumps `loadSeq` (the Settings draft takes the real values) and calls `onLoaded` (look, editor, default scope applied). Timers start from an effect and stop on unmount. Covered by Lydia's `e2e/t14-round2.spec.ts` (all green) and Hrongar's `controller.test.ts`.

## Must-fix 2: start-up (fixed), figures

`distill:libraries` now waits at most `SHARED_WAIT_MS` = 300 ms for a Shared probe, then answers the last result (first time: `offline` with this PC's cached notes); one probe per library at a time (`probes` map, `running` promise reused, late rejection swallowed, timer cleared). I re-measured in Electron, four runs, fake host answering 6 s late, window to hook-ready (same method as Lydia's [T14r2-1]):

| run | no-Shared baseline | Shared host 6 s late |
| --- | --- | --- |
| 1 | 299 ms | 894 ms |
| 2 | 307 ms | 783 ms |
| 3 | 316 ms | 626 ms |
| 4 | 316 ms | 885 ms |

Before (round 1): 4.9 s. Limit (A): 1.5 s and at most 1 s above the baseline; the worst run here is 894 ms (+595 ms). Hrongar's 761/809/763 ms agree. The Shared library turns `online` and the pill `Synced` when the probe answers ([T14r2-1] passes). The 300 ms wait is paid once per poll while the host is slow, which is the price of the design; the page already polls every 4 s.

## Key-leak grep (distinctive fake key, text, base64, hex and a 12-character piece, over the whole app home, `state()`, `page.content()`, console and the reply)

No hit on: a good Save; a Save refused by read-only mode (settings.json a directory); a credential store whose `set` throws an error carrying the key; a damaged `credentials.bin` replaced by a Save and emptied by a remove (the file holds only base64 of the encrypted blob, never the key); a store whose read error text carries the key. The fake store file holds it on purpose and is outside the app home.

## Should-fixes

1. **Contrast (fixed).** Aura scope ink per ground: `#102020` on the light grounds, white on Slate, Umber, Cobalt, Olive, black on Moss and Ash; Hrongar's lowest is 4.86 (Olive). Lydia's test computes the ratio from computed styles on all 14 Aura grounds, Light and Dark, and passes. The black ink on Moss and Ash is correct (no slate tone reaches 4.5:1 there) and still differs from the Aura ink `#0B0B0A`, so the reference "a colour of its own" spec holds. Synced pill on Dark `#22302F` / `#CFE3DF`; Light and Aura keep the design's pair. The values are named custom properties on `:root` and follow `data-aura-theme`: tokens only, as the repo has done since T7. They remain (A) for Grant.
2. **List retry (fixed).** Backoff 2, 4, 8 s then every 15 s per failing folder, never shorter than the one before; a failure never triggers an immediate relist (`again && !failed`); `library-list-error` "Could not list <name>. Trying again." on the library row; the retry ends when the library leaves the list or is unreachable and `ensure()` lists it when it is back; not-found subfolders go to `gone`; nothing listed is dropped. **The StrictMode double-list fix is sound:** the shell builds `new Sidebar(..., { attachFirst: true })`, which lists nothing and keeps no timer until `attach()` runs from an effect; the effect's cleanup sets `live=false` and clears the timers, and StrictMode's second effect run re-attaches and calls `ensure()`. A thrown-away render never lists. Unit tests construct it without the option and stay live at once.
3. **Damaged or undecryptable key (fixed).** `credentials.get(...).catch(() => null)`; a replace calls `set`, a remove always calls `delete`; the file stores' `set` and `delete` start from `{}` on a damaged file (`DamagedStore`) and write a valid file; `get` still reports the damage; `load` answers `claudeKeySet: false`. Verified both at the store and with a fake `safeStorage` over a garbage and a `{bad` `credentials.bin`.
4. **Synced pill dark pair (fixed)**, see 1.
5. **Relative `DISTILL_FAKE_CREDENTIALS_FILE` (fixed).** Test runs only (unpackaged, `DISTILL_E2E=1`): one stderr line naming the variable, `app.exit(2)` before the IPC is registered, no store used, nothing created; the value and any file content are never printed. [T14r2-2] passes, absolute path accepted silently.
6. Review nits also taken: stale Settings draft, no scope badge for a note whose library is gone, stale `.settings-<pid>-<n>.tmp` cleaned on a good load, temp file fsynced before the rename, crash window documented in `store.ts`.

## Ruling: ISSUES 67 (3), the library shape

**Acceptable; no test has to change.** T3's `e2e-electron/t3-store.spec.ts` compares the list exactly as `{ id, name, scope, isObsidianVault, reachable }` with a Shared library that has **no host** (`reachable: false`); [T14r2-1] needs `status` on a Shared library **with** a host. `status` only on a Shared library with a host (absent on Local and on `no-host`) satisfies both, both pass, and `status` carries information only when a host exists. It is a conditional shape, which is slightly awkward for a hook, so I recommend the Planner amend the T3 contract line (and `reference/HOOK.md`, already updated by Hrongar) to say "`status` is present on Shared libraries with a host" rather than leave it as a surprise; changing T3's test to `toMatchObject` is not needed now and would need Planner approval. Say so in the contract; no round 3.

## The `[design] t4-sidebar.spec.ts:113` flake: cause and fix

Not app code. I could not make it fail in 9 normal design runs (three `pnpm ref` and six design-only), then reproduced it at once under CPU load (six busy loops on the 4-core box, `--repeat-each 40 --workers 4`): 2 of 40 failed, always at line 124, `expect.poll(y of the second library header).toBeCloseTo(y0, 0)`: expected 568, received 570. After collapse and re-expand the header is stable at 570; it is `y0` (read at line 117, right after `openSidebar()`) that was early. **Cause: the spec takes its baseline before the design page's layout has settled.** The design screen (`Main.dc.html`) loads Inter and JetBrains Mono from Google Fonts with `display=swap`; the sandbox cannot reach them (the proxy refuses the host), and the swap/fallback reflow plus the shim's MutationObserver tagging land a few pixels of height after the sidebar's test ids are already attached. Under load the baseline is read before that, 2 px early, and `toBeCloseTo(.., 0)` (±0.5 px) fails; the polling retry cannot help because the settled value never returns to the early one. The app side has local fonts and never moves. I did not run a font-blocking experiment, so the font reflow is the most likely source of the 2 px rather than proven; the settling-then-measuring mechanism is shown.

**Recommended fix (test side, Planner to approve; Lydia):** in `reference/t4-fixture.ts` `openSidebar` (design branch) wait for `document.fonts.ready` and then for the second header's `y` to be the same on two reads 100 ms apart, and/or in the spec take `y0` by `expect.poll` until stable. Fallback: compare the expanded y with the y measured after the first expand (relative), or use tolerance 3 px. Do not change `proto-shim.js`.

## Nits for later tasks

1. The store is read-only only after a `load` that failed. A `save` before any `load`, or a file that becomes unreadable after a good load, is not detected at Save time (the page always loads first, so this is theoretical); a stat/read check inside `save` would close it.
2. `controller.reload()` marks `readOnly` only when the newest request fails; a failure of an older request during a newer one is ignored, which is intended, but the two-timer interplay deserves one more unit test.
3. Previous nits 5 and 6 (remove/rename keep the cached store, watcher and sync name until restart; Add accepts any folder) are unchanged from T3, as agreed.
4. The 300 ms Shared wait is a number (A); Grant may prefer 0 with a pure poll, at the cost of a first answer that is always "offline".

## Questions for Grant (unchanged from round 1, still open)

1. The colour values of ISSUES 64 (7) and 67 (4) (`#DDE8E6`, `#2F4545`, `#3F5858`, dark `#A9BDBD`, `#22302F` / `#CFE3DF`, the Aura scope inks).
2. Electron `safeStorage` as the credential store and the 15 px Source size.
3. The numbers marked (A): 1.5 s start-up, 300 ms Shared wait, retry steps 3/6/12/15 s and 2/4/8/15 s.
