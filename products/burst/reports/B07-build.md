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
