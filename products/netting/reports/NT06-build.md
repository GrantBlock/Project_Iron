# NT06 build report (Hrongar, Coder Team A)

**Result:** Lydia's NT06 tests (64) pass unedited; full suite 643/643; `pnpm build` green. Merged `netting/NT05-events` (r2) and `netting/run`; TEST-CONTRACT.md and ISSUES.md conflicts kept both sides (NT05's ISSUES row renumbered 11).

## Files
- `core/src/files/store.ts`: routes and logic (files, Range, If-Match/412/428, versions (10), Trash (30 days), overwrite, move/copy, uploads (5 MiB parts, SHA-256), quota/413, `/quota`, `/admin/services`, export stub, `file.changed|deleted|restored` events).
- `core/src/files/paths.ts` (path checks), `core/src/files/db.ts` (tables), `core/src/adapters/disk.ts` (`DiskAdapter`, default `localDisk`).
- `core/src/server.ts`: `defaultQuotaBytes`, `adapters.disk`, `core.maintenance.run()`, registration.

## Notes
- Routes sit in their own Fastify scope (raw-body parser, error shapes with extra fields) so NT04/NT09 are not affected.
- Writes are temp file + rename; the check-and-write of a PUT is synchronous, so one writer wins per version.
- (A) choices: ISSUES row 12. No test was judged wrong.
