<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B13 test contract (Lydia)

Tests: `e2e/b13-polish.spec.ts` (browser, fake via `BURST_FAKE_URL`, token `test-token`), `e2e-electron/b13-main.spec.ts` (+ `e2e-electron/helpers/fake.ts`, and b01/b06/b07 Electron specs now use it), `src/native/b13-redirect.test.ts`. Builds on B04–B09 contracts. Desktop 1440x1000 unless noted.

## Test ids (new)
| id | element |
| --- | --- |
| `lane-header` + `data-lane-id` | one per `lane` element (Day, and per day column in Week), with the agent name (lanes=agent) or device name (lanes=device) as text, visible, at the lane's top (header top <= lane top + 2 px; first block not above it). May sit inside the `lane` or be a sibling in the same `day-col` with the same `data-lane-id` |

## Behaviour
- **Lanes:** names come from `/api/agents` / `/api/devices` `name`, shown in full text of the header (CSS may truncate visually, but text content contains the name).
- **DST:** on 2027-03-14 (Day `view=day&date=2027-03-14`, and Week `week=2027-03-08`), block `r-0314-lydia` (04:44-05:02 CDT, 18 min) has height = 18/60 x height of `hour-row[data-hour="5"]` of the view (the page's first `hour-row`, as B04) (+-2 px) and top = hour-row 4 top + 44/60 x row height (+-2 px). pxPerHour is read from the rendered hour row, whatever the day's hour count.
- **Kind checkbox:** `filter-kind[data-kind]` has DOM property `indeterminate === true` when some but not all agents of that kind are unchecked, `false` when all checked (and checked) and for other kinds. The test uses the first kind with >= 2 agents (Iron).
- **Sidebar:** at 1440x600 an element of `[data-col="left"]` (or the column) has computed overflow-y auto/scroll and scrollHeight > clientHeight; the column is at most 600 px tall, the page does not grow, and `conflicts-list` can be scrolled into view (top < 600).
- **Live conflicts:** with the page open and `live === "connected"`, (a) `POST /api/run-events` `ended` (`payload.status "succeeded"`, ts a minute before the other run's start) for the earlier run of a `device-concurrency` pair lowers `conflicts-count`; (b) a `started` + `ended` pair for a new runId (the fake creates a manual Claude Code run on pc-1) placed inside an existing pc-1 run raises `conflicts-count`. Both within 5 s, no reload (a window marker survives). Conflicts are reloaded debounced after a live run update.

## Electron (`xvfb-run -a pnpm e2e:electron`)
- `electron/main.cjs` source has no `child_process`, no `spawn(`, no `BURST_E2E`.
- Fixture: `helpers/fake.ts` `startFake()` runs `node --experimental-strip-types fake/cli.ts` with `BURST_FAKE_PORT=0`, parses `http://127.0.0.1:<port>` from stdout; `appEnv(fake)` sets `BURST_NETTING_URL` and `BURST_NETTING_TOKEN=test-token`, removes `BURST_E2E` and `BURST_DEV_URL`. Existing specs keep every assertion. The app loads fixture agents (`filter-agent` for irileth, lydia, hrongar, farengar) and `window.burst.config()` returns that URL and token.

## Unit: `will-redirect`
Assumed export in `src/native/links.ts`: `navigationGuards(shell: { openExternal(url): Promise<void> }, isAppUrl: (url: string) => boolean)` returning `{ willNavigate(event, url), willRedirect(event, url) }`; `event` has `preventDefault()`. `willRedirect` prevents exactly when `willNavigate` does (anything for which `isAppUrl` is false; malformed and empty URLs included), never opens a non-repository URL externally; `willNavigate` still opens repository links externally. `main.cjs` wires both to `contents.on("will-navigate" / "will-redirect")`.
