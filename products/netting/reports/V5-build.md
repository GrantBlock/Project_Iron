# V5 build report — Issue extraction and Answers writer (Hrongar)

Date: 2026-12-14 · Branch: `netting/V5-issues-answers` · Run 1b

## Built
- `core/src/voice/issues.ts`: `extractIssues` (deterministic parser: tables with a Question/Issue/Open question/Decision column, numbered and bullet items ending `?` or starting `Q:`/`Question N`/`Issue N`/`O<n>`, headings `Q<n>`/`O<n>`/`Issue N`/`Question N` or ending `?`, `**Question N**` blocks; options from nested bullets or an `Options:` line; fenced code and `Answers` sections ignored). AI fallback `voice.extract-issues` only when the parser finds nothing; reply validated against the file (case/whitespace-insensitive), unknown options dropped, deduped, file order, max 200 (A). `writeAnswers` appends or replaces one trailing `## Answers...` section, byte-identical prefix, file line ending, idempotent.
- `core/src/voice/issuesRoute.ts`: `POST /api/v1/voice/issues/extract { fileId }`, scope `voice`; registered with one line in `server.ts`.
- `core/src/files/store.ts`: read-only `readCurrent(userId, id)` (404 unknown/trashed/other user, 400 folder).

## Tests
- V5 tests: 60/60 passed, Lydia's tests unchanged. Full `pnpm test`: 1327 passed, 16 todo. `pnpm build` green.
- No ISSUES.md rows added (no wrong tests found).
