<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# T5 review, round 2 (Farengar, Reviewer Team A)

Scope: `git diff 0df0ea0 HEAD` (Lydia's round-2 tests 4b85678, Hrongar's fixes 1d20e78). Run in `products/distill/app`: `pnpm test` 439/439 (19 files), `pnpm lint` clean, `pnpm build` ok, `pnpm e2e --trace off` 87/87, `xvfb-run -a pnpm e2e:electron` 21/21. I did not re-run `pnpm ref`; I rely on Hrongar's 17 + 17. I read the code paths and the tests that exercise them (close/quit, tab close, CRLF, attach, rename, watch); the tree is unchanged apart from this file.

## Verdict: PASS

All three round-1 must-fix items and the four should-fix items are fixed in code, and each has a test that would fail without the fix. No data-loss, security or spec defect found. Remaining points are nits for later tasks.

## Round-1 items

1. **Quit/close flush: fixed.** `electron/main.cjs` holds every window's `close` (so an `app.quit()` too), sends `distill:flush` with a token and closes when the page answers `distill:flushed`. The reply is accepted only from the app page (`isAppPage(senderFrame.url)`), from the same webContents and for that token. `Workspace.flushAll()` flushes every tab. Tested by `e2e-electron/t5-round2.spec.ts` (window close, app quit, existing note): the text typed in the last 400 ms is on disk. Passes.
2. **Tab close keeps unsaved text: fixed.** `Workspace.close` awaits `flush()`; a tab that is still dirty or in conflict stays open with `editor-notice` and writes nothing. `Autosave.flush()` now rejects with the save error, `error` keeps the last one, timer saves still throw nothing. `Keep mine`, `Load theirs` or a working disk then lets the close through. Covered by `e2e/t5-round2.spec.ts` (failed save, never-saved note, conflict, close after recovery, clean tab closes at once).
3. **CRLF: fixed.** The editor holds LF text (`toEditorText`), each tab records its separator (`eolOf`) and every save writes `toFileText(text, eol)`, front matter included; reload and Load theirs re-read the separator; the `lineSeparator` facet is gone. Covered by unit tests (`t5-r2.test.ts`) and e2e (browser and Electron, byte check). A mixed file takes the majority separator and a lone CR becomes a line end on its first edit (ISSUES 34, (A)); open, Source toggle and type-and-delete write nothing.
4. **Concurrent pastes: fixed.** `createAsset` reserves names in the workspace before the `create` and moves on after an `exists`. A drop keeps going after a failed file, inserts embeds for the files that landed and names the failed ones in the notice.
5. **Pasted image extension: fixed.** `imageExtension(type)`: png, `.jpg` for jpeg, webp, gif (also bmp, avif, svg; unknown `image/*` is `.png`). Recorded (A) in ISSUES 35.
6. **IPC rename: fixed.** `distill:store:rename` throws `bad-path: <name>` unless the name ends in `.md` (case-insensitive), after the sender check and zod. `t5-ipc-rename.test.ts` passes. The second half (extension and size on `create`/`write`) is not done and is recorded as open for T15 (ISSUES 35); acceptable inside a library.
7. **Watch ids: fixed.** The watcher map is keyed by sender id + subscription id; `ipc.test.ts` shows another window's `unwatch` or same id leaves the first watcher alone. A rejected `distill:watch` drops the preload subscription, calls `onError`, and the workspace retries three times (2, 4, 6 s) then shows a notice.

## Specific checks

- **Hold cannot hang quit.** A 5 s timer ends the wait with `timeout`; a destroyed or crashed webContents resolves `gone`; a page without a flush handler (not yet mounted) answers clean at once; a second close during the flush is ignored, not stacked. After `unsaved` the window stays open once, the next close goes ahead (so the user can still quit, losing only the named note, as the notice says; ISSUES 32). `closing` state lets `win.close()` through, then `window-all-closed` quits as before.
- **Not triggerable by other pages.** The reply needs `senderFrame.url` to start with the start URL, the same `webContents` as the window waiting, and the live token. Tokens count up, so a page could guess one, but only the app page of that window passes the first two checks, and the worst outcome of a forged reply is an early close of the window it already controls.
- **CSP.** Applied to the app's HTML from `distill://` only (dev server and web build have none). `default-src 'self'`, `script-src 'self'` (no inline, no eval), `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`, `img-src 'self' blob: data:`, `font-src 'self' data: https://fonts.gstatic.com`, `connect-src 'self'`, `object-src`, `base-uri`, `form-action`, `frame-ancestors` none. Each looser entry has a reason: inline styles (React style props, CodeMirror), `blob:` (pasted images), the two Google hosts (the design system's `styles.css` @imports them, ISSUES 36). Reasonable and no looser than needed; the app and all e2e run under it. T15 can self-host the fonts and drop both hosts.
- **No test weakened.** 1d20e78 touches none of Lydia's files (`e2e/`, `e2e-electron/`, `test/`, `t5-fake-bridge.ts`); 4b85678 only adds (two specs, one unit test, 12 lines in the fake bridge, the contract's "Round 2"). Hrongar added tests of his own (`t5-r2.test.ts`, an `ipc.test.ts` case), additive.
- **ISSUES 32-36** match the code (quit flush, tab close, CRLF, should-fix 4-7, nits 8-12). Item 11 is reverted as stated: `hasDesktopBridge` is now a simpler form, same behaviour. Row 36 keeps the CSP as Open (A), correct.
- **Grant's rules.** No new dependencies (package files unchanged); no YAML repair rule; no header change; no backwards-compatibility code; tokens only (no CSS changed); no secrets, real IPs or personal details; every new file has the SPDX header.

## Nits (later tasks, none blocks)

1. `main.cjs` imports `setTimeout`/`clearTimeout` from `node:timers` for no need (globals work); harmless.
2. The second close after an `unsaved` warning discards that note's text without a further prompt. This is the documented (A); a "Close anyway" button could come with T15.
3. Flush tokens are a plain counter; a random token would make the forged-reply case moot. Low value because of the sender checks.
4. `eolOf` counts line ends by splitting the whole body on every open and reload; fine for notes, noting only for very large files.
5. IPC `create`/`write` extension and size limits (open, ISSUES 35) for T15.

## Questions for Grant

None. Round 2 passes; the pull request into `development` is ready for your merge.
