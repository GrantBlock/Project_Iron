# B03 review r1 (Farengar)

**Verdict: CHANGES REQUESTED**

Checked: `app/src/model/occurrences.ts`, `occurrences-extras.test.ts`, `fake/server.ts` route, `PLAN.md` line, against `tickets/B03.md` and SPEC. `pnpm test` (94 pass), `pnpm lint` and `pnpm build` are clean. Lydia's `b03-occurrences.test.ts` is unchanged since a139ca5. SPDX headers present on all three files. Only `products/burst` changed (lane OK). Missed rule (start + grace < now, strict) matches the ticket. DST handling is correct: fall-back takes the first repeat, spring-forward gap moves forward, London and Chicago cases verified.

## Must-fix

1. **RRULE `INTERVAL`, `COUNT`, `UNTIL` are silently ignored** (`occurrences.ts:116-150`, `rruleRule` reads only FREQ/BYHOUR/BYMINUTE/BYMONTH/BYMONTHDAY/BYDAY). The schedule shows wrong occurrences with no error.
   - `FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;BYHOUR=9`, window 2027-01-01 to 2027-02-01: returns 4 occurrences, expected 2 (verified).
   - `FREQ=DAILY;COUNT=3;BYHOUR=9`, same window: returns 31, expected at most 3 (verified).
   - Fix: either implement them (needs a DTSTART anchor, which the Schedule schema lacks, so INTERVAL > 1 and COUNT cannot be right without one) or throw "unsupported" like the FREQ check at line 140, so bad rules are visible. Throwing is the minimal safe fix; also document it in the PLAN line.
2. **Ordinal BYDAY (`1MO`, `-1FR`) is treated as every Monday/Friday** (`occurrences.ts:132-138`, `c.slice(-2)` drops the ordinal). `FREQ=MONTHLY;BYMONTHDAY=1;BYDAY=1MO` is fine by accident, but `FREQ=MONTHLY;BYDAY=-1FR` would throw at line 142 and `FREQ=WEEKLY;BYDAY=1MO` expands every Monday. Reject ordinals (throw) or implement them.
3. **Performance for dense crons is poor for a year window** (`occurrences.ts:63-69` calls `Intl.formatToParts` about 4 times per candidate). Measured on a 2027 year window, America/Chicago: `0 4 * * *` 18 ms; `*/5 * * * *` (105,120 occurrences) 1.6 s; `* * * * *` (525,600) 7.6 s, blocking the fake server and the UI thread. Fix: compute the UTC offset once per local day (or per DST transition) instead of per time, and/or cap the result count. Must-fix only if you accept any user-entered `* * * * *`; otherwise at least cap and document. Reviewer view: do the per-day offset, it is a small change.

## Nits

- `cronField` (`:73-88`): empty parts and open ranges are accepted silently: `"1,,2"` and `"-5"` give `Number("") = 0`. Validate non-empty tokens.
- `cronField` has no month/day names (`MON`, `JAN`); throws. Fine if intended; say so in the header comment.
- `cronRule` `:104`: `*/2` in day-of-month counts as restricted for the dom-or-dow OR rule; Vixie cron treats any field starting with `*` as unrestricted.
- `:98` `.sort()` without a comparator; harmless for 0-6 but use `(a, b) => a - b`.
- RRULE `byDay` (`:132`) is not de-duplicated or sorted, so `describeSchedule` can print "Weekly Thu, Mon".
- RRULE `BYSETPOS`, `BYSECOND` (used by fixture `s-backup`, harmless), `WKST` are ignored without error.
- PLAN.md line is a decision that departs from SPEC line 197 (`cron-parser` + `rrule`). It is marked [Coder], not Grant-approved; flag it to Grant (the ticket says "pre-approved", not mandatory, so likely fine).
- `nextOccurrences` for an unsatisfiable cron (`0 0 31 2 *`) scans about 2048 days then returns `[]`; fine.
