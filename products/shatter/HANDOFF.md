# Shatter — Run 1 Handoff (`shatter/run`)

- **Start:** 2026-12-11T04:02Z (10:02 PM Central, 2026-12-10) · Planner (Irileth), autonomous (Grant asleep). Session 1.
- **Stop starting new tasks:** 08:17Z (2:17 AM Central, 4 h 15 min after start) or at the first usage warning. Session 2 (3:00 AM Central) continues from this file.
- Push check passed: `shatter/run` cut from `origin/claude/wizardly-mccarthy-8aivw6` (holds `development`, Grant's latest session branches and the brief) and pushed at 04:02Z.
- Task loop: `SPEC.md` "Task loop" (Lydia tests first → Hrongar builds → Farengar reviews → Lydia tests), all Opus 5.5; one task branch each (`shatter/T<n>-<slug>` (A)), squash-merged into `shatter/run` by the Planner after the Tester passes. No agent merges into `development` or `main`.

## Night 2 (2026-12-12, Planner, Irileth)

- **Start:** 03:17Z (9:17 PM Central, 2026-12-11), Max plan. Push check passed; merged Grant's planning branch `claude/wizardly-mccarthy-8aivw6` (Night 2 brief, roadmap, icons) into `shatter/run`.
- **Collide T51 test build: Done** (branch `collide/T51-resedit`; links in `../collide/HANDOFF.md`, files in R2 `windows/test/` only, live `windows/` unchanged).
- Loop (RUN.md Night 2): Coder Opus 5.5, Tester and Reviewer Sonnet 5.5, one review round, Planner fixes nits.

## Board

| ID | Task | Result |
| --- | --- | --- |
| T1 | Scaffold from the Collide shell + icons + reference harness | Done (04:22Z): Vitest 65, e2e 8, Electron 4, ref screens 4/4 app 4/4, lint clean; review 1 round; ISSUES 3, 4 |
| T2 | Sessions + Shatter files + save location + Sessions list | Done (09:18Z): Vitest 98, e2e 17, Electron 6, ref 8/8, lint clean; review 2 rounds; ISSUES 5 |
| T3 | Mesh VPN control + status light + Nodes list | Done (09:33Z): Vitest 148, e2e 25, Electron 8, ref 8/8, lint clean; review 1 round + 2 nits; ISSUES 6 |
| T4 | Collide transfer (watch save folders) | Done (night 2, 03:55Z): Vitest 207, e2e 29, Electron 8, ref 8/8, lint clean; review 1 round (5 fixes); ISSUES 7; first full e2e run 12 fails under load, all pass alone and on re-run |
| T5 | Clipboard: right sidebar, Clipboard + Copies | Done (night 2, 04:05Z): Vitest 292, T5 e2e 10/10, lint/build clean; review 1 round (8 fixes); ISSUES 8 |
| T6 | Claude Code hand-off: inbox, `shatter` command, hook, summaries | Done (night 2, 04:40Z): Vitest 370, e2e 49, Electron 8, ref 8/8, lint/build clean; review 1 round (7 fixes; `~/.claude.json` auto-fill removed, D29); ISSUES 9, 10 |
| T7 | Source shortcuts + Resume + web view | Done (night 2, 05:14Z): Vitest 415, e2e 64 (T7 16), Electron 11, lint/build clean; review 1 round (3 fixes + nits: shortcuts from other PCs ask before opening (A), UNC refused, View only blocks keys); ISSUES 12, 13, 14 |
| T8 | Embedded VNC | Done (night 2, 05:53Z): Vitest 472, e2e 78, Electron 14, ref 8/8, lint/build clean; x11vnc through the bridge draws a frame; review 1 round (6 fixes + nits: mesh-only targets dialled by address, timeouts, backpressure, password straight to noVNC); `@novnc/novnc` 1.7.0 (D3); UltraVNC on Windows waits on Grant (ISSUES 16) |
| T9 | Open port + New VNC session | Done (night 2, 06:19Z): Vitest 506, T9 e2e 17/17, Electron 2/2, lint/build clean; review 1 round (1 fix + nits; host bridge kept strict, Grant question in ISSUES 18) |
| T10 | Saved chat list | Done (night 2, 06:55Z): Vitest 537, e2e 106, Electron 20 (1 flake: t8-vnc.spec.ts:126, passed alone), ref 8/8, lint/build clean; review 1 round (loopback route dropped: saved-chat nodes must be mesh nodes); T10 Electron tests alias 100.64.0.2 on lo (needs root); ISSUES 19, 20 |
| T11 | Test build (offline installer) | Done (night 2, 04:50Z, Planner-built, no review round): no Wine (resedit + JS uninstaller); `Shatter-Setup-0.1.0-offline.exe` 82,159,047 B, SHA-256 `b0d8a1bdf64a8f32ff3dfd0015996e3e9591a33a876d96434ba7bfdd379e9d01`; `Shatter-0.1.0-portable.exe` 81,852,955 B, SHA-256 `263613ac5cb49152923ef6c98ece13a16b794cf05ee6eb8c3bf3c5e634ee31e3`; Shatter.exe icon (7 sizes), name, version 0.1.0 checked. Not uploaded (no target); files not kept (cloud container): rebuild with `pnpm dist:offline`. Vitest 372; ISSUES 11 |

## Stop note (2026-12-11 16:30Z, Planner)

- **Session 1** (04:02Z–~05:00Z) stopped at the 5-hour usage limit during T2. **Session 2** (09:00Z) merged T2 and T3, then hit the 5-hour limit again at about 09:50Z, during the T4 review. At 16:27Z the planning session (Grant's business hours) said: start or continue no task; push everything and stop. Not done for that reason: the draft pull request `shatter/run` → `development` and the issue #2 morning report.
- **`shatter/run`** (this branch): T1, T2, T3 Done and merged (Vitest 148, e2e 25, Electron e2e 8, ref 8/8, lint clean at the T3 merge).
- **T4 Collide transfer** — branch `shatter/T4-collide-transfer` at `afb1007` (pushed). Holds T1–T3 (merge b7c8902), Lydia's tests (831bbf0, 98ab6e6, afb1007) and Hrongar's build (ade2f16). Last run (Hrongar + Lydia's two test fixes): Vitest 198/198, T4 e2e 4/4, Electron e2e 8/8, ref 8/8, lint/build clean; the full browser e2e was 28/29 before Lydia's list-order fix and was not re-run after it. **Farengar's review was cut off by the usage limit: no verdict.** Next: Farengar reviews `b7c8902..afb1007` (brief in this run's task loop), Lydia runs all suites, Planner merges. Hrongar's (A) choices are in `ISSUES.md` row 7 on that branch (Collide folders in `collide-folders.json`; Unsorted session when none open; `sourcePC` = tailnet name or computer name; first look is the baseline, re-saved markup re-sent; flagged files only logged).
- **T5 Clipboard** — branch `shatter/T5-clipboard` at `b3a769e` (pushed), cut from the T4 *tests* (no T4 code). Lydia's acceptance tests only; no app code. Next: merge `shatter/run` (after T4) into it, then Hrongar builds. Lydia's (A): clip count per session but storage limit per PC; copied files kept by reference (0 bytes); plain text from Claude/ChatGPT/Claude Code saved as Markdown; the clipboard at start and Shatter's own copies are not captured; Pin moves a clip from Copies to Clipboard; a pull lands in Copies; the host waits 2 s for a PC's answer.
- **T6 Claude Code hand-off** — branch `shatter/T6-claude-code` at `4129321` (pushed), cut from the T5 tests. Lydia's tests **incomplete** (stopped at the limit): `src/native/host/summaries.test.ts`, `src/native/inbox/`, `src/native/local/`, `tests/fixtures/inbox/` only; no CLI, e2e or hook-doc tests yet. Next: Lydia finishes them.
- **T7–T11** not started. T11: Wine still segfaults in this container (`wine cmd /c echo` → segmentation fault, 04:07Z), and the repo holds no recorded Wine fix from Collide Run 4b (ISSUES 63 there is still Open). Draft (not yet approved by Grant): set the exe's icon and version without Wine (`win.signAndEditExecutable: false` plus a pure-JS resource editor such as `resedit` in an `afterPack` step; new dev dependency, needs a PLAN.md line).
- Known: T2's `runtime.test.ts` failed once in a full run and passed alone (possible flake); Hrongar saw one unexplained unit failure once in 10 runs during T3.

## Night 2 result (2026-12-12 07:00Z, Planner)

- **Board complete:** T4–T10 built, reviewed (one round each, Farengar), tested (Lydia) and squash-merged into `shatter/run`; T11 test build made without Wine. Final full run on the T10 branch (= `shatter/run` app): Vitest 537/537, Playwright e2e 106/106, Electron e2e 20/20 (one flake, `t8-vnc.spec.ts:126`, passed alone), `pnpm ref` 8/8, lint and build clean.
- **Collide T51:** test build 0.1.2 in R2 `windows/test/` (links in `../collide/HANDOFF.md`), branch `collide/T51-resedit`, not merged.
- **Planner decisions this night (A), for Grant to confirm:** T6 no auto-fill from `~/.claude.json` (D29; ISSUES 10); T7 a shortcut created on another PC asks before it opens anything here (ISSUES 13/14); T8 UltraVNC starts only with a Grant-provided `ultravnc.ini` path (ISSUES 16); T9 the host VNC bridge stays strict (ISSUES 18); T10 saved-chat nodes must be mesh nodes, no loopback (ISSUES 20); T11 `publish: []` and the `app-builder-lib` patch (ISSUES 11, Draft).
- **Grant checks on Windows:** `TESTER-NOTES.md` (T5 clipboard adapters, T6 `shatter.cmd` and installer marker, T7 webview, T8 UltraVNC and Credential Manager, T11 install/uninstall).
- Known flakes: `runtime.test.ts` (T2), `t8-vnc.spec.ts:126` under full-suite load. T10 Electron tests add 100.64.0.2 to `lo` (need root; fine in the cloud box).

## Grant's answers (2026-12-14, ElevenLabs voice Q&A call)

- **Night 2 (A) decisions approved:** no auto-fill from `~/.claude.json` (ISSUES 10); a shortcut made on another PC asks before it opens anything (13/14); UltraVNC starts only with a Grant-provided `ultravnc.ini` path, and Run 2 S8 adds the Settings field for it (16); the host VNC bridge stays strict (18); saved-chat nodes must be mesh nodes (20); `publish: []` and the `app-builder-lib` patch (11).
- **Run 2 (`RUN2.md`):** on hold; S5 in Run 2; D15 dropped.

## Next step

Grant reviews the draft pull request `shatter/run` → `development` and the ISSUES rows marked for Grant. Run 2 (START.md): Frag, Collide as a tab type, improvement 3 (Live/Mark).

## Run 2 (2026-12-16, Planner, Irileth)

- **Start:** 2026-12-16T03:03Z (9:03 PM Central, 2026-12-15). Branch `shatter/run2` cut from `origin/development`, merged `claude/epic-ride-cccqra` (Grant's newest session branch) and `claude/wizardly-mccarthy-8aivw6` (tonight's run order); push check passed 03:06Z.
- Loop: Lydia (Tester, Sonnet) tests first, Hrongar (Coder, Opus 5.5) builds, Farengar (Reviewer, Sonnet) reviews, Lydia retests. Task branches `shatter/S<n>-<slug>`, squash-merged into `shatter/run2`.
- Order (RUN2.md): S12, S13, S14, S16, S10 build check, S6, approved S9 rows (none yet), S2, S1, S8, S10, S11. Stop starting tasks 8:30 AM Central.

## Run 2 result (2026-12-16 06:44Z, 12:44 AM Central, Planner)

- **Grant's highest priority is done (2026-12-14): every Project Iron app runs and can be demoed in Shatter.** S12 launcher, S13 Builds panel, S14 device frame and S16 Frag threads are built, reviewed and tested, and squash-merged into `shatter/run2`. Then S6, S2 and S1 were done too. S8 already existed from Run 1. S10 (Windows build) was not allowed tonight.
- **Final state of `shatter/run2` (Lydia's S1 check):** Vitest 896 passed / 1 skipped, lint and build clean, Playwright e2e 154, Electron e2e 51 passed / 1 skipped, `pnpm ref` 8. Launcher (`tools/iron-demo`): 36 tests, including the real Hoard start. No file under another product's folder or `packages/` changed.
- Loop as briefed: Lydia (Sonnet) tests first, Hrongar (Opus 5.5) builds, Farengar (Sonnet) reviews, Lydia retests. One task branch each, squash-merged. No real Claude Code CLI calls; Electron e2e under xvfb.

| ID | Task | Result |
| --- | --- | --- |
| S12 | Demo launcher `tools/iron-demo/` + `apps.json` | Done. 127.0.0.1:4400 only, `GET /status`, `POST /apps/<name>/start` and `/stop`; runs only argv from `apps.json`; Host/Origin checked; whole process group stopped. Rows: hoard 4318 `/hoard/`, frag 4401, distill 4402, jolt 4403, burst 4404, netting-desktop 4405. All six started and stopped for real in the cloud box. Review: 2 must-fix + 6 nits fixed. ISSUES 21–25 |
| S13 | Builds panel | Done. "Project Iron builds" in the left panel: status dot, version/branch, Start / Stop / Open. Open shows the app in the session in front, or in "Project Iron demos". Offline message when the launcher is not running. Shatter starts no process itself. Review: 2 must-fix fixed. ISSUES 26–27 |
| S14 | Device frame | Done. Phone 412 × 915, Tablet 834 × 1194, Fit; remembered per app; a real `<webview>` reports innerWidth 412 / 834; Frag captures the framed page. Approved first round. ISSUES 28–29 |
| S16 | Frag on demo tabs | Done. One Frag thread per app (origin + first path segment), label `Shatter · <app>`; at most 20 app threads kept (A). Approved first round. ISSUES 30–31 |
| S10a | Early build check | Linux build only (no Windows builds tonight) |
| S6 | AI rule | Done. Settings → Frag (Netting host `[netting-host]`, Claude Code path, per PC `frag.json`); Frag's message box is not shown unless the route is Netting core or Claude; Netting first, Claude Code never started while Netting is up; route rechecked after save and every 30 s. `START.md` "D31 (as built)" row. Approved first round. ISSUES 32–33 |
| S9 | Grant's feedback | No approved rows: nothing built |
| S2 | Collide as a tab type | Done. Collide 0.1.2 pinned (test fails on a version change); Collide's own snip and Markdown editors and header mounted read only; open/save only in the session folder or Collide folders; Save writes Collide's own bytes; snip callouts shown; Open in Collide on clips and dropped files. Collide's editor packages approved as devDependencies (`PLAN.md`). Approved + hardening round. ISSUES 34–37 |
| S1 | Headscale server field | Done. Settings → This computer "Headscale server" (`[headscale-url]`); Connect runs `up --login-server <url>`; empty keeps `up`. Approved; Planner fixed 2 nits. ISSUES 38 |
| S8 | UltraVNC settings file | Already built in Run 1 (T8 review); nothing new |
| S10 | Windows test build 0.2.0 | **Not built** (no Windows builds tonight). Next session that may build: `pnpm dist:offline` as T11 (resedit, no Wine); check icon and version 0.2.0 |
| S11 | Handoff | This section, draft PR into `development`, sprint summary on issue #2 |

## For Grant (Run 2)

Grant's Windows checks are in `TESTER-NOTES.md` "Run 2" (S12 launcher start-up with no window on the Omen, S14 Phone frame of Hoard, S16, S6, S2, S1 on the Omen and the work laptop).

Questions, each with its ISSUES row; the run used the (A) defaults:
1. S12 (21, 23, 25): web-only builds for Frag, Jolt and Burst; the start-up launcher is stopped only by ending `node.exe`, which leaves apps running; on Windows no `taskkill` once the top process has exited; `SystemDrive`/`windir` in the app environment. Is a Burst page with no data good enough until Burst adds a demo mode (23)? Jolt needs two extra installs (24).
2. S13 (26): Open reuses the session named exactly "Project Iron demos"; one view per session; the panel polls only while the left panel is shown.
3. S14 (28): the frame's border is cut off on the side that touches a small viewing area; frame buttons do nothing on a non-http page (grey them out?).
4. S16 (31): app threads in memory only (they end with the window); at most 20 kept, oldest dropped (drop empty/idle first?); a page that navigates to another site keeps its thread until reopened.
5. S6 (32): is the "D31 (as built)" table row the right record? Should Settings → Frag show the route in use?
6. S2 (34, 35, 37): should Collide's Close (and closing a session) ask "Close without saving?"; shapes on a plain `.md` are dropped on Save (offer `.collide`?); a Connected PC opens only files in Collide folders; ask Collide's next run for a one-document editor export.
7. S1 (38): `http://` only for localhost/127.0.0.1; bracketed IPv6 accepted.
8. S9: your Shatter 0.1.0 feedback rows, one area at a time.

## Next step

Grant reviews the draft PR `shatter/run2` → `development`. Then: S10 Windows build in a session that may build; Shatter Run 3 (S3 Collide sidebar, SH1–SH8 with S4/S5) once Netting core is on the Boxx. Tonight's queue continues with Netting NR8–NR10, then Jolt Run 2 (`docs/run-queue.md`).

