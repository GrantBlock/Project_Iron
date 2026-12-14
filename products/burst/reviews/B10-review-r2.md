<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B10 review r2 (Farengar)

Commit ab195d9 ("B10: review r1 fixes") against `B10-review-r1.md`. Verdict: **PASS**.

## Checks run (products/burst/app)
`pnpm test` 157/157, `pnpm lint` clean, `pnpm build` ok (`check-no-dev-token` ok). e2e not re-run: the commit touches no e2e or fake files; Hrongar reports 26/26.

## r1 must-fix
1. `unescapeText` is now a single pass (`/\\([nN,;\\])/`); `C:\\new\, x` reads `C:\new, x`. Test added. FIXED.
2. A `Z` DTSTART now keeps `tz: "UTC"`, so a weekly 15:00Z event shows 9:00 CST, then 10:00 CDT after 2026-03-08. DST test added. FIXED.

## r1 nits
- Colon scan is one linear pass outside quotes (test with a 120k-char line). Done.
- `END:VEVENT` always closes the event and resets depth; events after an unclosed VALARM are kept (test). Done.
- RRULE jump-ahead to just before the window, with COUNT adjusted (checked the DAILY and WEEKLY arithmetic by hand, and the boundary tests cover COUNT +/-1). Done. Remaining (A), documented in the build report: DAILY with BYDAY and COUNT still steps from DTSTART under `MAX_STEPS`.
- All-day loop limited to the days inside the window. Done.
- `status: "error"` shows "Calendar unavailable" (`data-testid="calendar-status"`); `useEvents` got a server snapshot. Done.
- `.event` font-size now `var(--label-size)`. Done.

## Rule checks
Changes are under `products/burst/` only, SPDX headers present, no hex colours, no secrets, Lydia's files unchanged.

## Must-fix
None.
