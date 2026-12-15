# V9 review r1 (Farengar)

Branch `netting/V9-handoff`, docs-only diff vs `netting/run`: `HANDOFF.md`, `PROGRESS.md`, `TESTER-NOTES.md` only.

**Verdict: CHANGES (one factual error, minor).**

## Factual error (blocking)
- `TESTER-NOTES.md`, "Cloud suite runs (V9, merged V6 + V7)": says `pnpm test` x3 "1800 passed" and `pnpm test:speech` x3 "278 passed". Those are the V7 **r1** numbers. V7 r2, PROGRESS V7 and HANDOFF "Run 1b result" all say 1806 Vitest and 283 pytest. Make the three places agree (re-run and record the real figure, or use 1806 / 283).

## Checked, correct
- PROGRESS V1-V9 rows match `reviews/V*-review-*.md`: V1 PASS in 1 round; V2-V7 CHANGES then PASS (2 rounds); V8 CHANGES then PASS (2 rounds). Test counts per row match the review runs (later counts reflect merges).
- HANDOFF "Run 1b result": board, round counts and ISSUES 43 (placeholder hashes), 54 (`voice.summary`, Draft for Grant), 55 (core zip writer swap) match PROGRESS/ISSUES. New items are marked (A) or Draft (not yet approved by Grant). No Grant decision changed.
- TESTER-NOTES "Run 1b (voice)" covers VOICE criteria 1-8 (setup, speech GPU, Hoard over tailnet, Frag record, Distill T16, leak check) and NA10.
- No real names, IPs, hosts or secrets; placeholders `[netting-host]`, `[phone]`, `[pc-1]`, `[hoard-url]` only. `100.64.0.0/10` and `127.0.0.1` are generic ranges.

## Notes (non-blocking)
- The existing "For Grant" section (HANDOFF line 160) is unchanged; the V9 "Before the host check" items sit in "Run 1b result". Acceptable; consider a one-line pointer.
