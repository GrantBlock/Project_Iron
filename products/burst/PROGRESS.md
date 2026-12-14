# Burst — Progress

| Task | State | Notes |
|---|---|---|
| B01 Scaffold from the Collide shell | Done 2026-12-14 | Done (~10:00Z): Vitest 9, e2e 8, Electron e2e 1, lint/build clean; Electron + React shell renamed Burst, `burst://` origin with a self-only CSP, icons byte-copied from white-on-mauve, inline `BurstMark` (currentColor), accent `#8F8793`, frame (Today ‹ ›, Day/Week/Month, Lanes, Local/Shared, collapsible sidebars), `window.__burst.state()` v1; review r1 PASS (nits only); retest PASS. **For Grant:** Geist font not loaded (Google Fonts) until local files exist (ISSUES 7); Lanes default Off (8) |
| B02 API contract + fake Netting server | Done 2026-12-14 | Done (~10:10Z): Vitest 64, e2e 8, lint/build clean; zod schemas for every SPEC type (UTC `Z` times, IANA tz), fixture week (3 devices, 7 agents of all 4 kinds, 24 runs in all 9 statuses incl. a DST week, 5 conflicts one per rule, a plain different-device overlap), fake Netting server on 127.0.0.1 (Bearer token, idempotent run-events, test controls, recorded integration calls), `pnpm fake` under Node strip-types; review 2 rounds (r1: invalid status stored, no body cap, error codes; r1 must-fix 1 on the repo URL overruled, ISSUES 10; r2 PASS); retest found `pnpm fake` crashing (fixed, regression test added, Planner rechecked 401/200). **For Grant:** rule ids, 404 on unknown runs, `Event.busy` proposal (ISSUES 9) |
| B03 Occurrence expansion, missed/parked | Tests in | |
| B04 Week view | Tests in | |
| B05 Day, Month, Lanes | Not started | |
| B06 Left sidebar, filters, settings.json | Not started | |
| B07 Run detail panel | Tests in | |
| B08 Live status (WS) | Not started | |
| B09 Conflict rules | Not started | Stretch |
| B10 Personal events (CalDAV) | Not started | Stretch |
| B11 Claude Code hook script | Not started | Stretch |
| B12 Handoff and checks | Not started | Must, last |
