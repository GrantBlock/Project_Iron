<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B04 build report (Hrongar, Burst Run 1)

Branch `burst/B04-week` (B01–B03 merged; Lydia's `app/e2e/b04-week.spec.ts` and `CONTRACT-B04.md` unchanged).

## What was built
- **Data layer `app/src/data/`**
  - `client.ts`: `createClient({ baseUrl, token })` → `devices()`, `agents()`, `schedules()`, `runs({ from, to, agent, device, status, since })`, `run(id)`, `occurrences({ from, to })`, `getText()`; Bearer token; every response parsed with the model's zod schemas; `ApiError(status)`.
  - `config.ts`: Electron → `window.burst.config()` (main process); browser dev/e2e → `VITE_BURST_FAKE_URL` with `test-token` (dev builds only); else not configured (the view says "Not connected").
  - `time.ts`: Central (America/Chicago) local dates, Monday weeks, local-midnight windows (DST-safe, via the model's now-exported `localParts`/`zonedToUtc`), labels.
  - `blocks.ts`: `mergeAll` = B03 `mergeRuns` + runs no occurrence predicts (manual/retry, no-plannedStart); `buildBlocks(items, schedules, dates, now)` → day, minute, drawn minutes, lane/lanes; `layoutSideBySide` (transitive overlap groups, first free lane, uses the 8 px minimum). Reusable for Day / Lanes (B05).
  - `sync.ts`: `startSync(store, client)` loads devices/agents/schedules once and runs + occurrences for the week's window on every `week` change (latest wins); `upsertRun(store, run)` for live updates (B08).
- **Store / hook** (`shell/store.ts`): state gains `week` (Monday), `now` + `nowPinned`, `selectedRunId`, `data`; `weekBlocks(state)` (memoised) feeds both the view and `state().blocks`; hook adds `week.start`, `blocks`, `selectedRunId`. `shell/url.ts` parses `?week=` (any date → its Monday) and `?now=`; clock ticks every 30 s unless pinned.
- **Week view** (`views/WeekView.tsx`, styles in `shell.css`): 7 `day-col`s Mon–Sun, 24 equal `hour-row`s (48 px, 15-minute lines), `now-line` only in the week of `now`, `block`s with `data-run-id`/`data-status`/`data-agent`, agent colour left edge, min 8 px, side by side on overlap, click → `selectedRunId` (outline). Statuses: planned ink outline; running accent fill + pulsing live edge; succeeded steel; failed signal red-orange; missed dashed; parked striped; queued dotted; cancelled muted struck; skipped faint dashed. Header: Today ‹ › (`today`/`prev`/`next`) and the week range label. Opens scrolled to an hour before the first block.
- **Electron**: `src/native/ipc.ts` adds `nettingOrigin()` (dev: `BURST_NETTING_URL` loopback http only, default `http://127.0.0.1:4317`; packaged: none), `contentSecurityPolicy()` (`connect-src 'self'` + that origin only) and the `burst:config` channel (app page only); preload exposes `window.burst.config()`.
- **Playwright** (`playwright.config.ts`): two web servers — `pnpm fake` on `BURST_FAKE_PORT` (default 4317) and `pnpm dev --port BURST_APP_PORT` (default 1420) with `VITE_BURST_FAKE_URL`; sets `process.env.BURST_FAKE_URL` for the specs; no server reuse.
- **Fix**: `fake/server.ts` `HttpError` used a TypeScript parameter property, which Node's type stripping rejects, so `pnpm fake` crashed on this branch; now a plain field.
- Docs: `app/reference/HOOK.md`, `app/CLAUDE.md` (commands, layout), ISSUES rows 12–13.

## Commands and results
| Command | Result |
| --- | --- |
| `pnpm test` | 9 files, 106 passed (new Coder tests: `src/data/data.test.ts` 10, `ipc.test.ts` +2) |
| `pnpm lint` | 0 problems |
| `pnpm build` | ok |
| `pnpm e2e` | 19/19 passed (B04: 11, B01: 8) |
| `xvfb-run -a pnpm e2e:electron` | 1/1 passed |
| manual | Electron with the fake on 4317 loads 41 blocks under the new CSP |

## Assumptions
ISSUES row 12 (A). Row 13: CONTRACT-B05 assumes `/api/occurrences` is `[]`, which is no longer true; affects B05 month counts, not B04.

## Questions for Grant
1. Should schedules with no run show predicted `planned`/`missed` blocks in Week (as now), or only real runs?
2. Viewer time zone: keep Central for everyone until Settings, or follow the computer's zone?
