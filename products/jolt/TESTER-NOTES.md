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
