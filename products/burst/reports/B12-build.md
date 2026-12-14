<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B12 build report (Hrongar, Burst Run 1): perf, network and screenshot checks

Branch `burst/B12-handoff` (B01–B11 at e64a841; Lydia's `e2e/b12-perf.spec.ts`, `e2e/b12-network.spec.ts`, `e2e/CONTRACT-B12.md` unchanged). HANDOFF is the Planner's.

## What was built
- **Fake** `POST /__test/seed-runs {count, week}` (`app/fake/seed.ts`, wired in `fake/server.ts`): no token; `count` integer 1–5000, `week` a real `YYYY-MM-DD` Monday, else 400. Adds `seed-0001`… (numbering continues on a second call), spread over Mon–Sun Central, starts 00:30–22:30 local so nothing crosses midnight, 5–30 min, statuses succeeded/failed/planned/running (running ones on Wednesday 08:00–08:40 Central, before the test's `now`), shared fixture agents with their default devices, no `scheduleId` (no occurrence merges with them). `POST /__test/reset` removes them. Coder test `fake/b12-seed.test.ts` (9).
- **A11 perf**: no rendering change needed; Week with 500 seeded runs (541 blocks with the fixture) is first fully drawn in **405 / 421 / 391 ms** (targeted run, full e2e run 1, run 2), limit 1000 ms.
- **A11 Month** (`pnpm shots`, test 2): 500 seeded runs, Month of 2026-12-16, ‹ twelve times; per step, click → hook shows the new month → two animation frames painted: **263, 118, 117, 168, 125, 107, 119, 139, 158, 155, 99, 149 ms; mean 143, max 263** (`reports/B12/month-steps.json`; the test fails above 1000 ms). The first step includes the first conflicts/runs fetch of an unloaded range; seeded runs sit in the start week only, so earlier months hold fixture data only.
- **A12 network (browser)**: Lydia's spec passes as written; no app change needed (fonts are local, ISSUES 1).
- **A12 network (Electron)** `electron/main.cjs`: before `ready`, switches `disable-component-update`, `disable-background-networking`, `no-pings`, `disable-domain-reliability`, `disable-breakpad`, `no-default-browser-check`, `no-first-run`, and `disable-features=MediaRouter,OptimizationHints,AutofillServerCommunication,CertificateTransparencyComponentUpdater,SpareRendererForSitePerProcess`. A `session.defaultSession.webRequest.onBeforeRequest` filter cancels every request that is not `burst://`, `data:`/`blob:`/`devtools:`, a `file:` inside `dist/`, the dev server origin (dev only) or the one Netting origin (http/ws); spell-check off. In `BURST_E2E=1` (not packaged) the main process keeps `globalThis.__burstNet = { seen, blocked }`. Coder test `e2e-electron/b12-network.spec.ts`: the three switches are set, the app reached Netting, nothing foreign was requested, and a main-process `net.fetch("http://192.0.2.1/")` is cancelled (`ERR_BLOCKED_BY_CLIENT`). The Electron run after this change showed no proxy denial for `redirector.gvt1.com` (one earlier run, before the probe fix and in parallel with the browser e2e, logged 5 such denials; not seen again, so the source of those may have been the parallel browser run).
- **A13 screenshots** `pnpm shots` (`app/playwright.shots.config.ts`, `app/shots/b12-shots.spec.ts`, same fake + dev server as `pnpm e2e`): `reports/B12/week.png`, `detail.png`, `sidebar.png`, `lanes.png`, `day.png`, `month.png`, `prototype-main.png`, all 1440x1000 (sidebar is an element shot). No `pnpm ref` harness: ISSUES 23.
- **Flaky b01-shell "hook reports version 1"** ("Execution context was destroyed"): no app code navigates or reloads (checked: no `location.*`/`reload` in `src/`); the cause is Vite's cold-start dependency optimiser reloading the first page. `vite.config.ts` now pre-bundles `react`, `react/jsx-dev-runtime`, `react-dom/client`, `zod` and warms `src/main.tsx` at start. Both full e2e runs after a wiped `node_modules/.vite` passed the test first time. (Not reproducible on demand, so "fixed" means "not seen in 2 cold runs".)
- Tooling: `pnpm shots` script; `shots/` and the shots config in tsconfig and ESLint's test override; `test-results-shots` ignored.
- `TESTER-NOTES.md`: 6 new Windows checks (settings.json restore, Calendars toggle, live updates, GitHub links in the browser, no outbound calls in a firewall log, speed).

## Week vs prototype (`week.png` vs `prototype-main.png`), visible differences
1. Header: built = light toolbar (mark, Today, ‹ ›, range, Day/Week/Month, Off/Agent/Device); prototype = dark Collide tab bar plus a second header row with a calendar icon, project line ("Project Iron · Netting + Designer · Team A"), Year view and Off/Project lanes.
2. Prototype week body is a planner page: "Dec 14 – 20 Weekly View" title, a Planning/Tonight run-fill box, a W49–W53 mini calendar, Notes, Key Focus and an Action list column; built has none of these, only the time grid.
3. Grid: built = 24 h, one row per hour, labels "1 AM"; prototype = grouped hours (Morning 7–9, Work day 9–9 in half hours "10:00 / :30", then Run 1 / Run 2 night-run strips 9P–2A at the bottom) with per-day stats headers ("✓ 7 × 1", R1 2h40 R2 2h05). Day headers: built light text "Mon 14" with a pill on today; prototype black filled pills "Monday 14".
4. Blocks: built = coloured status blocks (blue succeeded, red-orange failed, hatched parked, dashed planned) with left agent-colour edge and conflict dot; prototype = thin blue "working day" calendar bars and black succeeded / dashed planned cards inside the night-run strips.
5. Left sidebar: built = mini month, Local/Shared, Lanes, Agents/Devices/Status filter lists with checkboxes; prototype = Auto-fill, Tonight/Thu/Fri tabs, Clear night, Run 1/Run 2, Search actions, Where (Local/Shared), Project Iron (Netting/Designer "not allocated"), Night runs meters, Status chips, Calendars, Appearance. Prototype has no Agents/Devices lists.
6. Right panel: built shows "Select a run…" until a click (detail.png); prototype shows a populated "Action detail" (Netting · Code, Planned pill, Run / Queue / Starts / Estimate, Logs, Outputs, Summary, Send to Distill, Open in Shatter, Issue #2).
7. Footer: prototype has a legend row and a status bar ("Netting · connected · Tonight · Run 1 2h40 / 5h …", America/Chicago); built has neither (live status is in the hook only).
8. Type and colour: both use the system sans and the mauve accent `#8F8793`; prototype uses black for selection states where built uses the accent.

## Commands and results
| Command | Result |
| --- | --- |
| `pnpm install` | ok (lockfile unchanged) |
| `pnpm test` | 28 files, 282 tests passed (9 new: `fake/b12-seed.test.ts`) |
| `pnpm lint` | 1 error, in Lydia's `e2e/b12-network.spec.ts:2` (unused `Page`, ISSUES 24); 0 in Coder files |
| `pnpm build` | stops at `tsc --noEmit` on the same line (TS6133, ISSUES 24); the remaining steps run by hand (`vite build`, `vite build -c vite.electron.config.ts`, `check-no-dev-token`) all ok |
| `pnpm e2e` run 1 (BURST_FAKE_PORT=4342 BURST_APP_PORT=1442, cold Vite cache) | 66 passed (48.8 s); Week 500 runs 421 ms |
| `pnpm e2e` run 2 | 66 passed (49.0 s); Week 500 runs 391 ms (a first attempt started while run 1's Vite was still exiting and hit Vite 8's command lock; rerun clean) |
| `xvfb-run -a pnpm e2e:electron` | its `pnpm build` stops on ISSUES 24; built by hand, then `xvfb-run -a playwright test -c playwright.electron.config.ts`: 4 passed (b01, b06, b07, b12 new) |
| `pnpm shots` | 2 passed; 7 PNGs + month-steps.json in `reports/B12/` |

## Assumptions (A)
- Seeded runs use Central = UTC−6 (the seeded weeks are in winter); a summer week would be one hour off at the edges.
- The Electron filter allows only `file:` paths inside `dist/` (the protocol handler's `net.fetch`) and `devtools:`; links leave through `shell.openExternal`, which the filter does not see.

## ISSUES rows
- 23: no `pnpm ref` harness (A13); `pnpm shots` instead, differences by eye.
- 24: Lydia's `e2e/b12-network.spec.ts` unused `type Page` breaks `tsc`/lint, so `pnpm build`, `pnpm lint`, `pnpm e2e:electron` fail as written.

## Questions for Grant
1. ISSUES 24: may Lydia drop `type Page` from `b12-network.spec.ts` (one word) so build and lint are green?
2. ISSUES 23: build a `pnpm ref` harness later, and against which reference (the concept board differs in content), or accept `pnpm shots` + eye review for Run 1?

## Round 2 (Hrongar, review r1 fixes)

### Must-fix: `file:` check on Windows
- New pure helper `app/src/native/paths.ts` (bundled into `dist-electron/native.cjs`): `isInside(root, file, path)`, `fileUrlInside(url, root, path)` (`fileURLToPath(u, { windows })` + `path.resolve`), `distFileFor(url, root, path)`. Containment uses `path.relative` (not a string prefix), and lower-cases both sides when `path.sep` is `\` (win32). `electron/main.cjs` now uses it for both `distFile` (burst:// handler) and the `file:` branch of `allowedRequest`, with the real `path`.
- `app/src/native/paths.test.ts`, 11 tests, run with `path.win32` and `path.posix`: inside, outside, `..` (raw and `%2e%2e`/`%2f`/`%5c` encoded), sibling prefix (`dist-evil`), root itself, other drive (`D:`), UNC host (`file://server/share/...` and `\\server\share`), mixed case (accepted on win32, rejected on posix), and the exact r1 case `file:///C:/Users/.../dist/index.html` (now accepted). Not run on a real Windows machine (TESTER-NOTES firewall/launch check still applies).

### The 5 `redirector.gvt1.com:443` proxy rejections: the app, fixed
- Evidence: built app launched by hand under `xvfb-run` for 20 s with `HTTPS_PROXY` pointed at a local logging proxy (CONNECT answered 403) for that process only: 1 `CONNECT redirector.gvt1.com:443` per launch. A Chromium net log (`--log-net-log`) names the request: `GET https://redirector.gvt1.com/edgedl/chrome/dict/en-us-10-1.bdic`, i.e. the **spell-check dictionary download** of the browser process. It is not seen by `webRequest` (so not in `__burstNet`), and `setSpellCheckerEnabled(false)` alone does not stop it; moving `guardSession` before the e2e fake's `await` did not stop it either. The e2e launches the app 4-5 times, hence 5 rejections. Not the build step and not Playwright.
- Fix: `guardSession` also calls `ses.setSpellCheckerLanguages([])` (no languages, no dictionary), and runs first in `whenReady`, before any await. After: 0 CONNECTs in 3 manual launches, and 0 CONNECTs through the logging proxy for a whole `playwright test -c playwright.electron.config.ts` run (app and Playwright both behind it); `xvfb-run -a pnpm e2e:electron` under the agent proxy printed no `[agent-proxy]` line. Extra switches were not needed, so none were added.

### Nits
1. `chrome-extension:` removed from the allow-list.
2. `disable-features`: only names present in the Electron 33.4.11 binary kept (`strings` check): `SpareRendererForSitePerProcess`. `MediaRouter`, `OptimizationHints`, `AutofillServerCommunication`, `CertificateTransparencyComponentUpdater` dropped (not in the binary, so they did nothing). Round 1's text above presents them as effective; that was wrong.
3. `e2e-electron/b12-network.spec.ts` (Coder test): "foreign" now means anything other than burst:/data:/blob:/file:/devtools: and the exact Netting host:port seen in the `/api/` calls (was any `127.0.0.1:<port>`).
4. Vite warmup caveat stays as stated ("not seen in 2 cold runs").
5. `fake/seed.ts` comment: fixed UTC-6 is standard time (November-March), a daylight-time week is one hour off at the day edges, marked (A).

### Commands and results (round 2)
| Command | Result |
| --- | --- |
| `pnpm test` | 29 files, 293 tests passed (11 new in `src/native/paths.test.ts`) |
| `pnpm lint` | 0 errors |
| `pnpm build` | ok (tsc, vite page + electron, check-no-dev-token ok) |
| `pnpm e2e` (BURST_FAKE_PORT=4342 BURST_APP_PORT=1442) | 66 passed (51.0 s) |
| `xvfb-run -a pnpm e2e:electron` | 4 passed; no `[agent-proxy]` lines |
| Electron e2e behind a local logging proxy | 4 passed; 0 CONNECTs |

Lydia's tests (`e2e/b12-*.spec.ts`, `CONTRACT-B12.md`) untouched. No new ISSUES row: the gvt1 source was in the app and is fixed.
