# V5 build report — Issue extraction and Answers writer (Hrongar)

Date: 2026-12-14 · Branch: `netting/V5-issues-answers` · Run 1b

## Built
- `core/src/voice/issues.ts`: `extractIssues` (deterministic parser: tables with a Question/Issue/Open question/Decision column, numbered and bullet items ending `?` or starting `Q:`/`Question N`/`Issue N`/`O<n>`, headings `Q<n>`/`O<n>`/`Issue N`/`Question N` or ending `?`, `**Question N**` blocks; options from nested bullets or an `Options:` line; fenced code and `Answers` sections ignored). AI fallback `voice.extract-issues` only when the parser finds nothing; reply validated against the file (case/whitespace-insensitive), unknown options dropped, deduped, file order, max 200 (A). `writeAnswers` appends or replaces one trailing `## Answers...` section, byte-identical prefix, file line ending, idempotent.
- `core/src/voice/issuesRoute.ts`: `POST /api/v1/voice/issues/extract { fileId }`, scope `voice`; registered with one line in `server.ts`.
- `core/src/files/store.ts`: read-only `readCurrent(userId, id)` (404 unknown/trashed/other user, 400 folder).

## Tests
- V5 tests: 60/60 passed, Lydia's tests unchanged. Full `pnpm test`: 1327 passed, 16 todo. `pnpm build` green.
- No ISSUES.md rows added (no wrong tests found).

## r2 (2026-12-14, review r1 CHANGES)
- Merged `origin/netting/run` (V1); `server.ts` and `TEST-CONTRACT.md` conflicts resolved keeping both sides. No V5 ISSUES.md rows needed.
- B1: headings parsed by hand (`headingOf`, linear; closing `#` and trailing space stripped in code); bold, prefix and option-split regexes rewritten without overlapping quantifiers.
- B2: shared `fenceTracker` (``` / ~~~, longer markers, unclosed); `writeAnswers` replaces only a trailing Answers heading (any level) outside code with no fence after it, ignores indented code, closes an unclosed fence before appending. Duplicate `n`: last wins.
- B3: `MAX_BYTES` 1 MB (`TooLargeError`, code `too_large`; route 413), `MAX_AI_BYTES` 64 KB prefix sent to the AI and used for validation.
- Labels (Planner, A): file id (Q3, O2, N12, #4, table ID / `#` cell, `Question N`) else `Issue N`; `question` is the full text.
- Tests: V5 156/156; full `pnpm test` 1423 passed, 16 todo; `pnpm build` green. Lydia's tests unchanged.
