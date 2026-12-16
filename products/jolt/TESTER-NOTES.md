# Jolt — Tester notes (checks for Grant on Windows)

Lydia (Tester) and the Planner add a line for every check the cloud cannot run. Grant ticks them on his PCs.

## From the run start
- [ ] T10: the offline installer installs and runs on Windows against the fakes (`JOLT_FAKES=1`, A).
- [ ] Icons show in the window, taskbar, tray and installer (white-on-flame set).
- [ ] Windows clipboard private flags (SPEC Security 1) are the Agent's job (J9, built later); Jolt only shows what the fake Agent sends in Run 1.

## T1 (retest of b30ff14 + e63159f, Lydia)
Linux cloud, Chromium pre-installed. Test files unchanged since 92c6361 (empty `git diff`).
- install --frozen-lockfile, build, lint: clean.
- `pnpm test` (vitest): 37/37 in 5 files.
- `pnpm e2e --trace off`: 12/12.
- `xvfb-run -a pnpm e2e:electron`: 5/5.
- `pnpm ref --trace off`: 13 pass, 1 fail = the known prototype failure (Aura default theme; prototype reports `system`, ISSUES 5). All `[app]` ref specs pass.
- Desktop screenshot 1440x900 @1x (vite preview), no console errors. Frame is present: title bar (mark, Jolt, Shared tab, +), address bar (back/forward/up/refresh, path, search), Open | Folders | files | Clipboard, status bar ("0 items"). Visual nits (not test failures): the Folders sidebar and files columns have no visible divider and the headings "Folders" and "This folder is empty." sit at different heights/offsets; the Open column looks wider than the 260 px the tests check for the sidebar (it is the Open pane); overall low contrast on Lichen. Compare against the prototype by eye.
- Windows-only checks (not run here):
  - [ ] Window and taskbar show the flame icon (icon.ico) and the title is "Jolt".
  - [ ] Tray icon appears with tooltip "Jolt".
  - [ ] Default user-data folder is `%APPDATA%\Jolt`.
  - [ ] Frame looks right at 100% and 150% display scaling.

## T2 (retest of 082f668, Lydia)
Linux cloud, Chromium pre-installed. Test files unchanged by the Coder since e2bfbb9 (empty `git diff`).
- install --frozen-lockfile, build, lint: clean.
- `pnpm test` (vitest): 124/124 in 12 files (contract tests, seed data, schemas, symlink tests included).
- `pnpm e2e --trace off`: 17/17.
- `xvfb-run -a pnpm e2e:electron`: 9/9.
- `pnpm ref --trace off`: 13 pass, 1 fail = the known prototype failure (ISSUES 5).
- Windows-only checks (not run here):
  - [ ] J9 (later): the real Agent on Windows paths: protected folders (`%USERPROFILE%\.ssh`, `%APPDATA%\Microsoft\Credentials`, the Agent data folder), junctions and symlinks, drive roots.
  - [ ] T10: `JOLT_FAKES=1` on the installed app shows the pill connected.

## T5 (retest of 7821915, Lydia)
Linux cloud. Test files unchanged by the Coder since aeb7c48 (empty `git diff --stat` on `clip-filter/test`).
- `pnpm install --frozen-lockfile` clean; `npx tsc --noEmit -p .` clean.
- `clip-filter` `pnpm test`: 385/385 in 6 files (rules, fixtures 33 positive + 30 negative, privacy, repo-scan, purity, fail-closed).
- `app` `pnpm test`: 124/124 in 12 files.
- Windows-only checks (not run here):
  - [ ] J9 (later): the real Agent applies the filter (OS private flags, denylist, `@netting/clip-filter`) before anything is stored, including locally; a copy from a password manager leaves only a stub.
  - [ ] Confirm the default denylist process names against the real password managers and the Netting/Headscale admin UI (ISSUES 11).

## T3 (retest of 80187cf, Lydia)
Linux cloud, Chromium pre-installed. My test files are unchanged by the Coder since 7426751 (only the Coder's own `src/explorer/explorer.test.ts` changed). No server left running.
- install --frozen-lockfile, build, lint: clean.
- `pnpm test` (vitest): 222/222 in 17 files.
- `pnpm e2e --trace off`: 44/44.
- `xvfb-run -a pnpm e2e:electron`: 14/14.
- `pnpm ref --trace off`: 38 pass, 2 fail = the two known prototype failures (ISSUES 5 theme, ISSUES 13 pinned marker in History).
- Screenshot (desktop 1440 x 860, scale 1, fakes) compared by eye with the prototype. Visible problems:
  - The files column (530 px) clips the table: From is cut off ("pc-1 · Claude C") and Status is not visible. The prototype also shows no Status in its first view, but its From column has room.
  - Open column text is small and wraps the "Read only ... Dec 12, 2026, 09:00 AM" line; acceptable.
  - This PC and Other devices show a "come in the next update" line (ISSUES 15), where the prototype lists folders and devices.
  - Clipboard column is empty ("No clips yet"), as expected until its task.
- Check for Grant (ISSUES 15): Shift-click selects the range from the row the selection began with; a Ctrl-click adds or removes a row without moving that start. Please try Ctrl-click then Shift-click in a folder with several files and say if this is what you expect.
- Windows-only checks (not run here):
  - [ ] Add files opens the native Windows file dialog and uploads the picked files.
  - [ ] Download opens the Windows save dialog.
  - [ ] Pins and history persist after closing and reopening the installed app.

## T6 (retest of 78edf14, Lydia)
Linux cloud, Chromium pre-installed. My T6 test files and the fakes are unchanged by the Coder since 0f46184 (only `reviews/T6-review-r1.md` differs among them; the Coder added its own `src/clipboard/{strip,useClipboard}.test.tsx` and `saveName.nits.test.ts`). No server left running.
- install --frozen-lockfile, build, lint: clean.
- `pnpm test` (vitest): 326/326 in 25 files.
- `pnpm e2e --trace off`: 66/66 (22 of them T6).
- `xvfb-run -a pnpm e2e:electron`: 19/19 (5 T6).
- `pnpm ref --trace off`: 54 pass, 2 fail = the two known prototype failures (ISSUES 5 theme, ISSUES 13 pinned marker); all 8 T6 reference tests pass on both targets.
- Screenshot (1440 x 860, scale 1, fakes: text, markdown, image selected, masked, code) compared by eye with the prototype: same structure (sync switch, All/Text/Images/Code, Pinned then Recent, PC · app · time, Copy/Pin/Save to Shared). Differences, none blocking:
  - Delete wraps to a second line under the three actions (the prototype has no Delete).
  - Pin is greyed (until T7) and Pinned is empty; the prototype has 3 pinned.
  - Device and App selects, Clear button and a Type label per row are new; the sync text is cut ("pc-1, pc-2, …").
  - No online dot beside the PC name, and an image row shows no file name (the prototype shows one).
  - The masked row shows only the italic "Blocked: looks like a key".
- Windows-only checks (not run here):
  - [ ] Copy of a text clip puts that text on the real Windows clipboard (paste into Notepad).
  - [ ] Copy of an image clip pastes into Paint and into Word.
  - [ ] Save to Shared writes the file to /Inbox on the real Netting core.
  - [ ] J9 (later): a clip the real Agent masks or blocks shows only its stub.

## T8 (retest of 5426008, Lydia)
Linux cloud, Chromium pre-installed. None of my T8 test files (`client/test/`, `app/test/contract/t8-*`, `app/test/reference-host/`, `app/e2e/t8-*`, `app/e2e-electron/t8-picker.spec.ts`, `app/reference/` T8 files, `app/test/T8-CONTRACT.md`) changed since 725d732; the Coder's commits touched only app/client source, ISSUES and the reviews.
- `client`: install --frozen-lockfile, `pnpm test` 32/32, `tsc --noEmit` clean.
- `app`: install --frozen-lockfile, build, lint clean; `pnpm test` 424/424.
- `pnpm e2e --trace off`: 78/78 (12 of them T8).
- `xvfb-run -a pnpm e2e:electron`: 29/29 (10 of them T8).
- `pnpm ref --trace off`: 76 pass, 2 fail = the two known prototype failures (ISSUES 5 theme, ISSUES 13 pinned marker); the 11 T8 reference tests pass on both targets.
- Screenshot of the Electron picker window (820 x 560, scale 1, Frag Add photo, two images, one selected) by eye against the prototype's picker demo: same structure (title with mark, Recent / Clipboard / Local / Shared group, Accepts chip, card grid with name and "PC · app · time", selection line, Cancel and a primary button). Differences:
  - Cards show an image icon, not a thumbnail, and a narrow stray strip sits at the left of each card's preview box.
  - No close X at the top right; the primary button says "Select" (the prototype shows the host's verb, "Add to Frag").
  - Aura grey-green ground instead of the prototype's warm stone; title "Jolt — choose for Frag: Add photo" (the SPEC's) instead of "Jolt · pick for Frag (Add photo)".
- Windows-only checks (not run here):
  - [ ] The picker window stays on top of another app (for example Notepad in front of Frag) and takes keyboard focus; Esc and Enter work in it.
  - [ ] The reference host (`app/test/reference-host/host.ts`) runs on Windows against the real Agent and Jolt: pick a Shared file and a clip in 2 clicks.
  - [ ] The `localPath` temp copies land in `%TEMP%`, open in the host app, and are gone after 24 h.
  - [ ] The approval prompt appears in the main window when an app registers for the first time, and the token is kept in Windows Credential Manager.
  - [ ] J9 (later): the real Agent needs a token or an Origin check on the Jolt-facing picker endpoints (ISSUES 10).

## T4 (Lydia, retest at 09f371f, 2026-12-13)

Counts: `pnpm test` 37 files, 528 tests; `pnpm lint` and `pnpm build` clean; `pnpm e2e --trace off` 125 passed; `xvfb-run -a pnpm e2e:electron` 33 passed (one clean run; the first run after the build had 1 flake, see below); `pnpm ref --trace off` 90 passed, 2 failed (exactly ISSUES 5 and 13, prototype project); `client` `pnpm test` 32 passed. None of Lydia's files changed since 2d07085.

Flake triage (ISSUES 22): no test was changed. Under 3 to 4 parallel Electron runs two timing failures reproduced, both of the same shape: something that happens right after launch or after the previous request is not seen. (1) T8 "a clip comes back in 2 clicks": the second request's picker window did not open within 10 s (`pickerPage`). (2) T6 clipboard (Copy, masked/blocked): after `capture()` the Clipboard panel stayed at 0 rows for 5 s. Not reproduced: T2 status pill, T6 Save to Shared. Both look like a missed `jolt.pick.requested` / `clip.captured` event with the relist on stream (re)open arriving late, so they are written for the Coder, not hidden in the tests.

Windows checks (on a real PC, J9):
  - [ ] Real drag from Windows Explorer into Jolt and from Jolt to Explorer (the specs only drag between Jolt's own rows).
  - [ ] Replace in the clash dialog puts the old file in the real Recycle Bin (This PC) and the old version in Netting's Trash (Shared); a newer change from another PC opens the conflict window.
  - [ ] Protected folders on a real PC: `%USERPROFILE%\.ssh`, `%APPDATA%\Microsoft\Credentials` and the Agent's own data folder never appear in the tree, list, search or History; also through a junction or symlink and with short (8.3) names.
  - [ ] The `.jolt-new-folder` placeholder: New folder and copying an empty folder into This PC leave no visible placeholder, and what lands in the Recycle Bin is acceptable (ISSUES 21; Grant: add `POST /v1/local/mkdir`).
  - [ ] Key-file warning with real `.env`, `*.pem`, `*.key`, `id_rsa` files (Add files, drag, Copy/Paste, a folder holding one); the log holds patterns only.
  - [ ] Other devices on a real tailnet: expand, copy a file to Shared, an offline PC shows its last-known list.

## T7 (Lydia, retest at 47bfff0, 2026-12-13)

Counts: `pnpm test` 40 files, 565 tests; `pnpm lint` and `pnpm build` clean; `pnpm e2e --trace off` 152 passed (the first run had 1 failure, `t2-status` "the pill and state().netting never disagree across a stop and a start"; it passed alone and in the full rerun, so one timing flake, not reproduced; a leftover dev server of an earlier run of mine had also to be stopped); `xvfb-run -a pnpm e2e:electron` 36 passed twice; `pnpm ref --trace off` 98 passed, 2 failed (exactly ISSUES 5 and 13, prototype project; the 4 T7 reference tests pass on both targets); `client` `pnpm test` 32 passed. None of Lydia's test files changed since 1003ef8 (the Coder changed only `reference/HOOK.md` and merged the T7 shim into `reference/proto-shim.js`, as the contract asks).

Race check (ISSUES 22): 8 runs of `t8-picker t6-clipboard t7-pins` in Electron, 4 in parallel twice (logs in `app/test-results/race/`): 8 of 8 clean, 18 passed each. The earlier flake (about 1 run in 4) did not come back. The browser `t7-race` regression (stream held closed or reopening, 6 tests) passes.

Windows checks (on real PCs):
  - [ ] Pin a clip on one real PC: it shows under Pinned on another real PC within 2 s over the tailnet; Unpin on either removes it on both; a pin survives restarting Jolt and the Agent.
  - [ ] Pull from a real peer: a clip copied on PC 2 is listed on PC 1 under Other PCs without its text; Pull fetches it through core, Copy puts it on the Windows clipboard; with PC 2 switched off the row greys and Pull is disabled.
  - [ ] A password-manager copy and a key-shaped copy never show a Pin button and never appear under Other PCs on another PC.
  - [ ] Pinned image: pin a screenshot, check the thumbnail and Copy as an image on another PC.
  - [ ] Unplug Netting (stop the core or the tailnet): Pinned and Other PCs grey with their last rows, this PC's clips keep working, everything is current within 5 s of the return.

## T9 (Lydia, retest at 49ce6dc, 2026-12-13)

Counts: `pnpm test` 46 files, 720 tests; client `pnpm test` 32 tests; `pnpm lint` and `pnpm build` clean; `pnpm e2e --trace off` 218 passed (66 of them T9); `xvfb-run -a pnpm e2e:electron` 46 passed (10 of them T9); `pnpm ref --trace off` 98 passed, 2 failed (exactly ISSUES 5 and 13, prototype project, as known). No flake this run. The Coder edited none of Lydia's files since 2fb9f5a (checked with `git diff --stat 2fb9f5a HEAD` over the specs, helpers, contract tests, unit tests and T9-CONTRACT.md). The prototype has no Settings screen, so T9 has no reference spec. No servers left running.

Windows checks (on real PCs):
  - [ ] `%APPDATA%\Jolt\settings.json` holds only `agentAddress`, `historyMax` and `maxMb` after changing every field, an address change and a restart; no code, token or key-shaped text; a hand-corrupted file starts Jolt on the defaults.
  - [ ] Enrolment code with a real Agent (J9): the code from the Agent shows in Device, one use only, expires; after enrolling the card says Enrolled and shows no code; the code is in no file under `%APPDATA%\Jolt`.
  - [ ] Denylist with real password managers (KeePassXC, 1Password, Bitwarden): a copy from each is blocked as app-denylist and shows as a stub; a name added in Settings (for example `notepad.exe`) blocks copies from that app after Save, and removing it lets them through again; the default entries cannot be removed.
  - [ ] Clip limits on a real Agent: history 5 keeps only 5 clips (older ones go at once, new captures keep it at 5); size limit 50 MB drops the oldest large clips; both come back after restarting Jolt and the Agent (the app pushes them again).
  - [ ] Agent address: switching to a second real Agent port reconnects the pill within 5 s; a non-loopback address is refused.

## T9b (Lydia, retest at 59283d1, 2026-12-13)

Counts: `format` `pnpm install --frozen-lockfile`, `pnpm test` 6 files, 123 tests, `tsc --noEmit` clean; `client` `pnpm test` 32; `app` `pnpm test` 47 files, 731 tests, `pnpm lint` and `pnpm build` clean; `pnpm e2e --trace off` 237 on the clean run (236 passed + 1 `t2-status` flake in the second run, see below); `t9b-jolt.spec.ts` alone 20 of 20; `xvfb-run -a pnpm e2e:electron` 48 passed; `pnpm ref --trace off` 98 passed, exactly the 2 known prototype fails (theme, pinned marker). No test file of mine (format tests, `rawzip.ts`, both e2e specs, helpers, T9b-CONTRACT, CONTRACT) changed since dcbbb27. No servers left running.

Flakes (not hidden): full `pnpm e2e` run 1 failed `t9b-jolt` "Update, my version is newer ... create-only" (6 serial tests after it did not run); the same file alone passed 20 of 20 and run 2 passed all T9b tests. Run 2 failed `t2-status` "the pill and state().netting never disagree" (known timing flake, T7 note); that spec alone passed 5 of 5. The T9b one is unexplained (once in 3 runs): the test creates a file in the Trash answer, so a slow Trash/stat is a possible cause; Farengar or Hrongar may want to run it a few times.

Windows checks (on real PCs):
  - [ ] Open a real `.jolt` made by Collide or Frag and a `.zip` from Netting Shared: they open like folders, `content/` and `assets/` list, a text file shows in Open, an image shows as an image.
  - [ ] Add photos from the Windows file dialog (several images) into a real app-session `.jolt`: the photos are in `assets/` after a refresh, the file opens in Collide/Frag later, an offline core disables the buttons.
  - [ ] A zip made by Windows "Send to compressed folder" (and a 7-Zip one) opens read-only with the note and disabled write buttons; a zip with a long or non-ASCII name works; a big zip near the cap is refused with an alert.
  - [ ] Update and Merge between two real PCs: both add photos to the same `.jolt` while offline, then reconnect; Update keeps the newer and puts the other in Trash (restorable), Merge keeps both and a same-name photo appears as `name (pc-2).ext` with the real device name.

## T10 (Hrongar, test build, 2026-12-13)

Counts (final run, 2026-12-13): `format` `pnpm test` 6 files, 123 tests, `tsc --noEmit` clean; `client` `pnpm test` 32, `tsc --noEmit` clean; `app` `pnpm test` 48 files, 741 tests (10 new in `src/native/demo.test.ts`), `pnpm lint` and `pnpm build` clean; `pnpm e2e --trace off` 238 passed; `xvfb-run -a pnpm e2e:electron` 48 passed; `pnpm ref --trace off` 98 passed, exactly the 2 known prototype fails (theme, pinned marker). No test file of Lydia's changed. No servers left running.

Flakes (T10 triage, ISSUES 27): of 3 full `pnpm e2e` runs, run 1 failed `t4-devices` "a device set offline …" once (it ran while a Linux package build loaded the box; that test alone passed 6 of 6 with `--repeat-each 6`; the failure text was not kept), run 2 did not start (the previous run's Vite dev server had not exited yet: "Found another Vite dev process"; wait a few seconds between runs), run 3 passed 238. The T9b one reproduced 2 of 10 with `--repeat-each 10`: `core get …/session.jolt: 404` thrown inside `expect.poll` in the gap between the Trash and the create-only write; a test timing issue, cause and a suggested test change in ISSUES 27 for Lydia.

Build config only; no Windows build was run in the cloud (run rule). Linux check: `pnpm dist:linux-dir` built `release/linux-unpacked/`; started under `xvfb-run -a … --no-sandbox` it opened one visible 1440×900 window titled Jolt with the title bar; `JOLT_FAKES=1` and `--jolt-demo` were both ignored (no fakes, no test hook, pill unreachable, no badge). The demo flavour (`--config electron-builder.demo.cjs`, linux dir) carried `dist-electron/fakes.cjs` and `joltDemo: true`; without the switch it was the normal app, with `--jolt-demo` or `JOLT_DEMO=1` it showed the "Demo data" badge and the pill went connected on the fakes. Output deleted after the checks.

Windows checks for Grant (build on the Windows PC: `pnpm install`, then the command):
  - [ ] `pnpm dist:offline` makes `release/Jolt-Setup-0.1.0-offline.exe`; it installs per-user without admin, offers the folder, makes Desktop and Start-menu shortcuts named Jolt, and the installer, uninstaller, shortcuts, taskbar and tray all show the Jolt flame icon (not Electron's).
  - [ ] The installed app (normal build) opens on the real Netting Agent (127.0.0.1:3800); started from a command prompt with `Jolt.exe --jolt-demo` or `set JOLT_DEMO=1` it is still the normal app: no "Demo data" badge, no made-up devices.
  - [ ] `pnpm dist:offline:demo` makes `release/Jolt-Setup-0.1.0-offline-demo.exe` (same app id: it replaces the normal install; uninstall one before trying the other). Started from the Start menu it is the normal app; started as `"%LOCALAPPDATA%\Programs\Jolt\Jolt.exe" --jolt-demo` it shows "Demo data" next to Jolt in the title bar, the pill is connected, and Shared, This PC (pc-1), pc-2 / pc-3 and the Clipboard show the synthetic seed. Closing Jolt drops the demo data (in memory only).
  - [ ] In the demo: Copy from the Clipboard column puts the text or image on the Windows clipboard (paste into Notepad / Paint). The picker from the reference host (`app/test/reference-host/host.ts`) needs the fake Agent's address, and the demo's fakes take a free port each start (A), so try the picker on the unpackaged app instead (`JOLT_FAKES=1 pnpm electron:dev`), or ask for a fixed demo port (ISSUES 26).
  - [ ] `pnpm dist` still makes `Jolt-Setup-0.1.0.exe` and `Jolt-0.1.0-portable.exe`; the portable exe starts without installing.

## Run 1 final suites (T10) (Lydia, branch jolt/T10-test-build at 025b122 plus the flake fix, 2026-12-13)

| Suite | Result |
| --- | --- |
| `format` `pnpm test` / `tsc --noEmit -p .` | 6 files, 123 tests passed / clean |
| `client` `pnpm test` | 32 passed |
| `app` `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm lint` | fine, passed, clean |
| `app` `pnpm test` | 48 files, 741 tests passed |
| `app` `pnpm e2e --trace off`, run 1 / run 2 | 238 passed / 238 passed, no failures |
| `app` `xvfb-run -a pnpm e2e:electron` | 48 passed |
| `app` `pnpm ref --trace off` | 98 passed, exactly the 2 known prototype fails (default theme, pinned marker) |
| T9b "create-only" tests, `--repeat-each 10` (both tests that match) | 20 of 20 passed |

Flake fix (ISSUES 27, Resolved): `e2e/t9b-jolt.spec.ts` "Update, my version is newer ... create-only": `readCoreJolt` threw a 404 inside `expect.poll` while the path was absent between Trash and the create-only write, and `expect.poll` does not retry a throwing callback. The poll now catches the error and returns an empty list until the file is back (marked `// UPDATED T10`); no assertion was weakened. No servers left running.

## Run 2 final retest (Lydia, branch jolt/R2-8-final on jolt/run2 at 4a15cf23, 2026-12-16)

Tasks (all on `jolt/run2`; suites below are the whole-branch result):
- R2-1 reference harness on prototype v2: `pnpm ref` 120 passed, only the 2 known prototype fails (ISSUES 5 default theme, ISSUES 13 pinned marker), same reasons.
- R2-2 Open from another app: request tab at the start folder, orange bar, dimmed files, Open in <host>, Cancel; no picker window; unit, e2e, Electron and reference specs pass.
- R2-3 Save to Jolt: full app with a Save here bar; the Save picker window is gone; passes (ISSUES 32 typecheck conflict: `pnpm build` and lint are clean).
- R2-4 (T12) demo installer: own `Jolt Demo` app id and user-data folder; passes (ISSUES 28 test conflict no longer failing).
- R2-5 Clipboard sections: Pinned, This PC with Clear, Other PCs, offline suffix; passes (ISSUES 33 line no longer failing).
- R2-6 conflict window per prototype v2: title, line, This PC and other-PC columns, button order; passes; the ISSUES 29 t9b Escape test passed in both full runs.
- R2-7 Netting offline switch (demo only): passes; the switch is absent without the demo.

| Suite | Result |
| --- | --- |
| `format` `pnpm test` / `tsc --noEmit -p .` | 6 files, 123 tests passed / clean |
| `clip-filter` `pnpm test` | 6 files, 385 passed |
| `client` `pnpm test` / `tsc --noEmit -p .` | 1 file, 35 passed / clean |
| `app` `pnpm test` | 58 files, 818 passed |
| `app` `pnpm lint` / `pnpm build` | clean / passed |
| `app` `pnpm e2e --trace off`, run 1 | 260 passed, 1 failed, 23 did not run (stopped after the failure; see below) |
| `app` `pnpm e2e --trace off`, run 2 | 284 passed, 0 failed |
| `app` `pnpm ref --trace off` | 120 passed, 2 failed: exactly ISSUES 5 and 13 on the prototype |
| `app` `xvfb-run -a pnpm e2e:electron` | 58 passed |

Reference host: `test/reference-host/host.ts` has no standalone command; it is a module the e2e and Electron specs drive against the fakes, so it ran in those suites (all pass).

Flakes:
- New, run 1 only: `e2e/t4-this-pc.spec.ts:313` "within one side, drag moves ... with or without Shift", line 328 `existsSync(pc.abs/p2.txt)` was still true right after `dest/p2.txt` appeared (the check runs between the copy and the removal of the original). Alone, 8 of 8 passed with one worker; with parallel `--repeat-each 8` it failed 1 of 8. Test timing or a move that is not atomic; not changed (suspect for ISSUES 22 style races).
- Not reproduced: ISSUES 29 t9b Escape (passed in both full runs), t2-status:87 (25 of 25 with one worker). `--repeat-each` with several workers fails t2-status because the e2e fakes use fixed ports 17810-17812; use `--workers 1`.

Windows checks for Grant (Run 2; build on the Windows PC):
  - [ ] Install the normal installer and the demo installer side by side: separate `Jolt` and `Jolt Demo` folders (program and user data), separate Desktop and Start-menu shortcut names, and separate taskbar groups (two icons when both run).
  - [ ] In the demo, the Netting offline switch turns the demo core offline and back; the status pill, Pinned and Other PCs headers follow; the normal build shows no switch.
  - [ ] Open from another app via the reference host (`pick`): Jolt opens or focuses and adds a new tab at the start folder; the bar is orange; files that do not match are dimmed; Open in <host> works in the bar and in the Open foot; Cancel and the close (X) answer the host with a cancel.
  - [ ] A clean clip sent to a host (pick from Clipboard) arrives; a masked or stub clip cannot be picked.
  - [ ] Save to Jolt via the reference host (`save`): Save here puts the file into Shared and into a This PC folder; it is refused on Other devices and inside a `.jolt`.
  - [ ] Clipboard sections: Pinned, This PC, Other PCs counts and order; Clear asks first, empties this PC only and keeps pins; Pull from another PC works.
  - [ ] Conflict window wording for a plain file and for a `.jolt` (title "<name> changed on two PCs", This PC column first, button order, Escape cancels).
  - [ ] Still open from Run 1: the T10 checks above (`pnpm dist:offline`, `pnpm dist:offline:demo`, `pnpm dist` and the portable exe, normal app on the real Agent at 127.0.0.1:3800, demo Copy to the Windows clipboard).
