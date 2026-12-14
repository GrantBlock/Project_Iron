# NT06 review r2 (Farengar)

Branch `netting/NT06-shared-store` @ 627244d. `pnpm install && pnpm test && pnpm build`: 721/721 pass (40 files), build green. Reviewed `git diff dec672a..627244d` for `core/src/files/store.ts`, `adapters/disk.ts` and `test/files/r2.test.ts`.

**Verdict: PASS (0 blocking).**

## r1 blockers
- **B1 fixed.** The only byte-serving route is `GET /files/:id` (`/files/by-path` returns metadata JSON). It now sends `Content-Security-Policy: sandbox; default-src 'none'`. Any type outside the inline allowlist (png, jpeg, gif, webp, pdf, text/plain) is served as `application/octet-stream` with `Content-Disposition: attachment`. An `onSend` hook adds `X-Content-Type-Options: nosniff` to every response from the files routes. Range (206) goes through the same header path. Tests cover html, svg, xml, js, xhtml and unknown extensions, upload-completed files, and a version restore.
- **B2 fixed.** `maintenance()` drops open uploads older than 24 h (A, `UPLOAD_TTL_MS`) by the injected clock: dir removed, row deleted. The declared size of open uploads is reserved against quota (`reserved()`, with complete excluding its own upload). Max 20 open uploads per user (A), the 21st gets 429. Tests use the fake clock and check the 24 h boundary, per-user isolation and slots freed after expiry.

## r1 nits claimed fixed
- N1 fixed: fsync of the temp file and best-effort fsync of the directory around every rename.
- N2 fixed: an expired Trash entry is purged and returns 404 on restore.
- N4 fixed: Range and full reads use `createReadStream`, with `Content-Length`; a missing blob gives 404.
- N7 fixed: `localDisk` reports `degraded` when `statfs` fails.
- N3, N5, N6, N8, N9, N10 are still open (non-blocking). Please note them in ISSUES.

## New non-blocking notes
- R2-1: the 24 h TTL, the 20-upload cap and the inline allowlist are (A); confirm them and record them in ISSUES (r1 asked for the TTL entry).
- R2-2: a part PUT racing `maintenance()` can leave an orphan part dir after the row is deleted. Narrow window; sweep it with N3.
- R2-3: the `git diff dec672a..627244d -- core` range also contains devices and ai files from other tickets, so it is not a clean NT06 diff. The files changes were reviewed in isolation.
