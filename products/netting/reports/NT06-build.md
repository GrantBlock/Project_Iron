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

## r2 (review r1 CHANGES: B1, B2)
**Result:** Lydia's r2 tests pass unedited; full suite 721/721 (40 files); `pnpm build` green. Merged `netting/run` (NT04, NT09, NT13, NT05): netting/run's code kept, plus the NT06 lines in `server.ts`; md files keep both sides (NT06 ISSUES rows renumbered 19, 20); `pnpm-lock.yaml` from netting/run, reinstalled.
- **B1:** every Shared-store response has `X-Content-Type-Options: nosniff`; downloads (full and Range, every path to the bytes) add `Content-Security-Policy: sandbox`. Types outside the inline allowlist (png, jpeg, gif, webp, pdf, text/plain) go as `application/octet-stream` with `Content-Disposition: attachment`.
- **B2:** `maintenance.run()` drops open uploads 24 h old (row and parts). The declared size of open uploads is reserved against quota. There are at most 20 open uploads per user; the next one gets 429.
- **Nits done:** N1 (fsync of the file and its folder before and after rename), N2 (an expired Trash entry is 404), N4 (Range and full reads stream from disk; a missing blob is 404, not 500), N7 (`statfs` failure reports `degraded`). Still open: ISSUES row 21.
