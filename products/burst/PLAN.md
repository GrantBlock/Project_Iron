# Burst — Run 1 Plan

Planner (Irileth), 2026-12-14 (start 09:51Z, Monday 3:51 AM Central). (A) = assumption. Brief: `SPEC.md`, `HANDOFF.md` (board B01–B12, answers O1–O14), tickets `tickets/B01.md`–`B12.md`, prototype `products/netting/desktop/apps/burst/` (read only), icons `design/app-icons/Burst/` (read only), accent `#8F8793` (O13).

Runs **in parallel** with Distill Run 1 session 2 and Hoard Run 1 session 1, tonight only (Grant 2026-12-13, `docs/agentic-dev-plan.md`). This run changes only `products/burst/**` and `burst/*` branches; shared `docs/*` files are append-only.

## Stop time
Stop starting tasks at **6:45 AM Central** (12:45Z). By **7:00 AM**: park, push, update `HANDOFF.md`, open a draft pull request `burst/run` → `development`, add the Burst part to the window's sprint summary on issue #2. Nothing after 7:00 AM. B12 starts by 6:05 AM Central (A). The queue rules override the spec's 4 h 15 min limit.

## Order
B01 → B02 → B03 → B04 → B07 / B06 / B08 (parallel where files don't overlap) → B05 → B09 → B11 → B10 → B12.
Must: B01–B08, B12. Stretch: B09–B11. Unstarted tasks roll to the next Burst run. Tests for later tasks may be written ahead in parallel (A).

## Task loop
Lydia (Tester, Sonnet) writes the acceptance tests first on the task branch → Hrongar (Coder, Opus 5.5) builds → Farengar (Reviewer, Sonnet) reviews → Lydia retests. One branch per task `burst/B<nn>-<slug>` from `burst/run`, squash-merged into `burst/run` by the Planner. Commit and push after every task. Test changes only with the Planner's approval, logged in `ISSUES.md`.

## Decisions used (Grant 2026-12-12, HANDOFF Answers)
O1 view-only · O3 opt-in hooks · O4 CalDAV read-only · O6 America/Chicago, Monday · O7 all 5 rules, 1 heavy run/device, 75 %/account window, business hours 9 AM–9 PM Central · O9 runs Shared, Local = "this device" · O10 Send to Distill button · O11 fake server, port `[burst-port]` · O12 90/30 days.

## Dependencies approved by the Planner (A)
React 18, Vite, TypeScript, zod, Vitest, jsdom, testing-library, Playwright, ESLint + typescript-eslint, Electron, electron-builder (as Collide/Distill); `cron-parser` (MIT), `rrule` (BSD), `date-fns-tz` (MIT) (SPEC); `ws` (MIT) for the fake's WebSocket; `tsdav` (MIT) for B10. Any other: a row in `ISSUES.md` first.
- (A) Draft (not yet approved by Grant): 2026-12-14 (Hrongar, B03): occurrence expansion is in-house over `Intl` (`app/src/model/occurrences.ts`), departing from SPEC's `cron-parser` + `rrule`; see ISSUES row 11. Covers cron 5-field and the RRULE subset Burst needs (DAILY/WEEKLY/MONTHLY with BYDAY/BYHOUR/BYMINUTE/BYMONTH/BYMONTHDAY, no DTSTART, local time in `tz`); INTERVAL≠1, COUNT, UNTIL, BYSETPOS and ordinal BYDAY throw "unsupported RRULE part"; at most 10,000 occurrences per schedule per call. `cron-parser`, `rrule` and `date-fns-tz` stay approved but are not installed (no unused deps).

## Never in this run
Real Claude Code CLI or AI API calls; Windows builds; real device, host or tailnet names, IPs, keys or tokens (placeholders `[netting-host]`, `[server-pc]`, `[pc-1]`, `[burst-port]`); edits outside `products/burst/`; merges into `development` or `main`; force-push.
