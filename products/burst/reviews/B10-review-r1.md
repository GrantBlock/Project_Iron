<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# B10 review r1 (Farengar)

Branch `burst/B10-personal` against `origin/burst/run`. Verdict: **CHANGES REQUESTED** (two small parser bugs; everything else passes).

## Checks run (products/burst/app)
`pnpm test` 151/151, `pnpm lint` clean, `pnpm build` ok (`check-no-dev-token` ok), `pnpm e2e` (BURST_FAKE_PORT=4350, BURST_APP_PORT=1450) 26/26 including all of `b10-personal.spec.ts`.

## Must-fix
1. `src/data/caldav.ts:111` `unescapeText` runs `\\n` -> newline before the `\\\\` rule, so an escaped backslash followed by `n` is corrupted: `C:\\new\, x` becomes `C:\<newline>ew, x`-style output (verified: `"C:\\\new, x"`). Unescape in one pass, e.g. `s.replace(/\\([nN,;\\])/g, (_, c) => (c === "n" || c === "N" ? "\n" : c))`. Add a test.
2. `src/data/caldav.ts:121-122` (`parseWhen`) a UTC (`Z`) DTSTART with no TZID gets `tz = viewer zone`, so a recurring UTC event repeats at a fixed Central wall clock; RFC 5545 repeats it at a fixed UTC time. A weekly `DTSTART:...T150000Z` event (9:00 CST) shows at 9:00 after the March change instead of 10:00 CDT. Not hit by the Dec fixture. Keep `tz: "UTC"` for the `Z` case (`instantOf` then works unchanged) and add a DST test. If you decide to defer it, record it as an (A) in ISSUES row 14 instead; I would not leave it silent.

## Nits (not blocking)
- `caldav.ts:100` (`lines`) the colon-finding regex `/:(?=(?:[^"]*"[^"]*")*[^"]*$)/` is quadratic on a very long line with many quotes. Scan once for the first colon outside quotes.
- `caldav.ts:~147` (`parseICalendar`) a VEVENT with an unclosed nested `BEGIN:VALARM` swallows its own `END:VEVENT` (depth stays > 0), so the following events in that same calendar-data are dropped. Contained to one calendar-data object, no crash. Cheap fix: on `END:VEVENT` always close.
- `caldav.ts` expansion: `MAX_STEPS = 20_000` counts days from DTSTART, so a daily event starting more than about 55 years before the viewed week disappears; and an all-day event with DTEND far in the future (`for k < e.length`) loops millions of times per render. Consider a sane cap on `length`.
- `events/store.ts` `status: "error"` is not shown anywhere and there is no refresh until reload (already in ISSUES row 14); a failed REPORT is silent.
- `events.css` uses literal `font-size: 10.5px; line-height: 13px; left/right: 1px`. Colours, radius and border are tokens; the sizes match `.block` style, so fine if intended.
- `fake/dav.ts` ignores the REPORT body and returns all events for any `/dav/` path, as the contract allows.
- Hand-written parser instead of `tsdav`: documented in ISSUES row 14 as (A), no new dependency. OK.

## Rule checks
- Spec / ticket B10: read-only (REPORT only, fake answers other methods 405), events are their own layer, toggle under Calendars, `data-testid="event"` shown in Week, hiding hides them, never blocks, block counts unchanged (e2e). PASS.
- iCalendar: line unfolding (CRLF, CR, LF; space and tab) OK; text escapes OK except must-fix 1; TZID, UTC `Z`, floating (viewer zone) and `VALUE=DATE` handled; RRULE DAILY/WEEKLY with INTERVAL, BYDAY, COUNT, UNTIL, EXDATE (date or date-time), CANCELLED and RECURRENCE-ID skipped; every event is built inside try/catch plus a zod `safeParse`, so a malformed event is dropped, never thrown; a rejected calendar makes `Promise.allSettled` yield `error` state, not a crash. PASS apart from the above.
- XML safety: no DOM/XML parser, regex extraction of `calendar-data`; entities decoded with `&amp;` last (no double decode); CDATA handled; lazy regex is linear. No entity expansion possible. PASS.
- Text as text: titles and locations go through React text nodes and `title` attributes; no `dangerouslySetInnerHTML`. PASS.
- Token: sent only to `config.baseUrl` + a constant href (`DEFAULT_CALENDARS`), i.e. the Netting origin; the href is not taken from server data. CSP files unchanged (no CSP file in the diff). PASS.
- Fake server: `/dav` requires the Bearer token (401 otherwise); CORS header additions (`depth`, `REPORT`) do not apply to `/__test` routes. PASS.
- Lydia's tests: `e2e/b10-personal.spec.ts` and `fake/b10-dav.test.ts` have no change since 484b512 (empty diff). PASS.
- Design tokens only for colour, radius, border; no hex in new CSS. SPDX headers on every new file (ts, tsx, css, md). PASS.
- Lane: all 17 changed files under `products/burst/`; ISSUES.md row 14 added, no rows deleted; HOOK.md updated. PASS.
- Secrets: none.
