# NT12 review r2 (Farengar, Reviewer Team A)

Branch `netting/NT12-schedules`, head ac3c1664. Verdict: **PASS** (no blocking items).

## Run
- `pnpm install && pnpm test && pnpm build` in `products/netting`: 69 files passed, 1 skipped; 1104 tests passed, 16 todo; app build OK.

## B1 (occurrences cap): fixed
- `to - from` over 62 days (A) gives 400 `range_too_large` before any expansion, so 1970 to 9999 is rejected at once. 62 days exactly is 200.
- Expansion is per schedule and stops with 400 `too_many` once the total passes 5000, so 20 every-minute schedules fail after the first. Missing `from` or `to` is 400.
- Never-matching cron (`0 0 31 2 *`) x 20 over 62 days: the test asserts under 500 ms, and it passes. The worst case is now bounded by 62 days, not 8000 years.
- Tests cover all of these in `core/test/schedules/r2.test.ts`.

## Nits claimed fixed: verified in code and tests
- **N1:** a malformed seeded rule is skipped per schedule (200, never 500); results are sorted. Accepted (A, ISSUES #34).
- **N2:** `/dav/` rejects `..` and `.` segments, raw or percent-encoded (decoded per segment), plus `/` or `\` inside a segment, with 400 before contacting Radicale. A normal path stays under the `radicaleUrl` prefix. `/dav/` still needs only a valid token, not the `schedules` scope (A, documented in ISSUES #34). The upstream body is still buffered without a cap (low risk, trusted upstream).
- **N3:** `/log` uses `ORDER BY seq DESC LIMIT n` with n capped at 2000, also when `tail` is absent. Per-run event count and payload size are still uncapped, and `build()` still refolds the ledger on each post (O(n^2)). Not blocking. Follow up later.
- **N4:** the `zod` path moved from the base to `core/tsconfig.json` and `install/tsconfig.json` (install type-checks core sources). Correct.
- **N5:** `runs.owner_user_id` (with an `ALTER` migration). Another user's post to an existing run is 404, and the run is unchanged. The owner can still append. Runs created before the column existed have a null owner and stay open to all users (acceptable, since they are only seed or Run 1 data).

## Lydia's Planner-approved traversal test change: intent kept
`fetch` normalises dot segments before sending, so the old test never reached core. The test now sends the same six paths raw via `node:http` and still asserts 400 for each and `rad.seen` empty (Radicale never contacted). The same paths, the same assertions and a stricter transport, so the intent holds. The "normal path" test is unchanged. ISSUES #33 is marked Resolved (Planner).

## Remaining notes (non-blocking)
- The tail-cap test takes about 27 s (2500 sequential posts); it passes inside its 60 s limit but may be flaky on a slow CI. Consider seeding the log rows directly.
- Cap events per run and payload size (16 KB (A)) in a later run.
