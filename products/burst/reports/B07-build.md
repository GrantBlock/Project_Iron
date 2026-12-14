<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B07 build report: run detail panel (Hrongar)

Branch `burst/B07-detail`. First merged `origin/burst/B04-week` and `origin/burst/run` (commit "B07: merge burst/B04-week and burst/run"): burst/run's fake, model, B03 report, ESLint and Vitest config kept (B02/B03 review fixes, B11 hook); B04's app/data/views/config kept; B04's `export` of `localParts` / `zonedToUtc` reapplied to burst/run's `occurrences.ts`; ISSUES rows 12–13 from B04 kept after burst/run's highest (11); PLAN kept burst/run's Draft wording.

## What changed
- `app/src/views/RunDetail.tsx`: the right sidebar panel on block select, with every test id of `CONTRACT-B07.md`: agent + role, status chip (`data-status`), planned vs actual (Central, "Mon Dec 14, 4:44 AM"), duration (`18m`, `1h 12m`), device, trigger, account, schedule in words + next 5 (B03 `describeSchedule`, `nextOccurrences`), log tail (`GET /api/runs/:id/log?tail=200`) with Open full log, outputs with Open in Jolt, summary with Send to Distill, Open in Shatter, GitHub links (iron only). A predicted occurrence (no run) shows its schedule, next 5 and "No run yet".
- `app/src/data/detail.ts`: the panel's data as plain functions (`detailOf`, `durationLabel`, `whenLabel`, `githubLinks`).
- `app/src/data/client.ts`: `log`, `openInJolt`, `openInShatter`, `sendToDistill`; the POST bodies are checked with the contract's zod schemas before they leave the app.
- `app/src/model/schemas.ts`: `JoltOpenSchema`, `ShatterOpenSchema`, `DistillAppendSchema`, `INTEGRATION_SCHEMAS` (ISSUES row 4, Draft).
- `app/fake/server.ts`: the integration routes validate bodies with those schemas (400, not recorded, on a bad body).
- `app/src/App.tsx`, `app/src/main.tsx`: the data client is passed to the panel through a ref filled when the Netting origin is known.
- `app/src/shell/shell.css`: panel and status-chip styles, tokens only.
- `app/playwright.config.ts`: `workers: 1` (specs share one fake; another worker's `/__test/reset` wiped recorded calls mid-test).
- Tests: `app/src/data/detail.test.tsx` (11), `app/fake/fake-extras.test.ts` (+1 zod rejection test).

## Results
- `pnpm test`: 153 passed (14 files). `pnpm lint`: clean. `pnpm build`: ok.
- `pnpm e2e` (BURST_FAKE_PORT=4337 BURST_APP_PORT=1437): 28 passed, incl. all 9 of Lydia's B07 tests (unchanged).
- `xvfb-run -a pnpm e2e:electron`: 1 passed.

## Assumptions
ISSUES row 14 (A).

## Round 2 (review r1 fixes, Hrongar)
Planner (Irileth): `electron/` is inside `products/burst/app`, so it is in B07's lane.

### Must-fix
1. GitHub links: new pure validator `app/src/native/links.ts` (`isRepoGithubUrl`, `isSafeBranch`, `branchUrl`). Parses with `new URL`; requires the input to equal the parsed `href` (nothing the browser would normalize: `..`, `%2e`, `\`, case, spaces), `https:`, host exactly `github.com`, no port, no username or password, no query or fragment, and a path of `/grantblock/project_iron/(issues|pull)/<digits>` or `/grantblock/project_iron/tree/<branch>`. Branch segments: no empty, `.` or `..`, only `[A-Za-z0-9._/-]`. `src/data/detail.ts` `githubLinks` uses it (issue links must be `/issues/`, pull request links `/pull/`); an unsafe branch gives no link instead of an encoded one. Tests: `app/src/native/links.test.ts` (9: `..`, encoded `..`, `javascript:`, `http:`, `file:`, look-alike hosts, `www.`/`gist.`, port, userinfo, `github.com@evil.com`, other repos, query/fragment) and +1 in `detail.test.tsx`.
2. Electron: `externalLinks(shell)` in the same file (shell passed in, not imported). `electron/main.cjs`: `setWindowOpenHandler(links.openWindow)` opens a valid link with `shell.openExternal` and always returns `deny`; `will-navigate` off the app always `preventDefault`s and opens externally only a valid link. Exported through `src/native/ipc.ts` into `dist-electron/native.cjs`. Tests: unit (2, in `links.test.ts`) and a new Electron e2e `app/e2e-electron/b07-links.spec.ts` (stubs `shell.openExternal`; 7 window.open tries and 2 navigations, only the 2 repository URLs reach the shell, one window, page stays on `burst://app/`).

### Nits
1. Log requests carry a request id (`useRef` counter); only the latest request's answer is applied, so a slow `tail=200` after "Open full log" (or after selecting another run) is ignored. Test added.
2. React keys: next-5 list, outputs and GitHub links use index plus value.
3. `loadLog` is a `useCallback` on `[client]`; the effect lists `[runId, loadLog]`, no bypass comment. `App`'s default `client` is now a module constant so the dependency is stable.
4. Action buttons (Open in Jolt per output, Send to Distill, Open in Shatter) are disabled while their call is in flight; a ref is the synchronous guard so two clicks in one batch still send one call. Test added.
5. `client.ts`: named helper `logLines` (drops each `\r` and only the one empty string a final newline leaves). Tests: +1 in `data.test.ts`.

### Results
- `pnpm test`: 166 passed (15 files). `pnpm lint`: clean. `pnpm build`: ok, `check-no-dev-token` ok.
- `pnpm e2e` (BURST_FAKE_PORT=4337 BURST_APP_PORT=1437): 28 passed. Lydia's `e2e/b07-detail.spec.ts` unchanged.
- `xvfb-run -a pnpm e2e:electron`: 2 passed (B01 + new B07 links).
