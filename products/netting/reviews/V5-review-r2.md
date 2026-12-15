# V5 review r2 (Farengar, Reviewer Team A)

Branch `netting/V5-issues-answers`, head 5d408b81. Verdict: **PASS** (no blocking; nits only).
`pnpm install` and `pnpm build` pass. `pnpm test`: 1422 pass, 1 fail: `test/events/feed.test.ts` "retention default (A) is 1000 events", a 5 s timeout under full-suite load (unrelated to V5; passed in r1). Worth a re-run on a quiet runner.

## r1 blockers re-probed (ad-hoc probe script, removed afterwards)
- **B1 closed.** `headingOf` is hand-written and linear. Measured: `# a` + 8k spaces + `#x` 1 ms (50k: under 1 ms); 10k `#` 1 ms; `# a # # # ...` 30k 0 ms; table row with 100k chars and 20k cells 17 ms; separator row with 30k dashes 0 ms; 30k nested `**` in a list item 2 ms, in a heading 8 ms; 100k-space list lines 1 ms.
- **B2 closed.** `## Answers` inside a ``` fence, a ~~~ fence, a 4-backtick fence, and an indented (4 spaces) code block: the original is a byte-exact prefix every time. Unclosed fence: the fence is closed first and the original is still a prefix. Idempotent on a normal trailing section. A trailing `# Answers` (level 1) is now replaced, matching the parser (r1 nit closed; the original is then not a prefix by design, documented in the function comment, as is dropping text after the section).
- **B3 closed.** Core `extractIssues` throws `TooLargeError` over 1 MB; the route returns 413 before and after decoding (test `r2.test.ts:241`, AI not called). The AI input is cut to 65,536 bytes (measured 65536 on a 200 KB file), and validated against that same prefix.

## Planner's short-label decision
Applied: label is the file's own id (`Q8` from `## Q8: Where?`) or `Issue N` (a numbered item without an id gave `Issue 1`). The Answers row prints `**label**`, so it no longer repeats the question. No remaining use of `label == question` found.

## Nits (not blocking)
- Route calls `readCurrent` (full read) before the size check; a very large stored file is read into memory first. Check size from the store's metadata if available.
- Duplicate `n` in `answers`: last wins (done, documented).
- A bare `Q7: Why?` line outside a heading, list or table is not an issue (only headings, list items, tables and bold blocks are). By design per VOICE; mention if V6 expects it.
