# NR8 build report (Hrongar, Team A, 2026-12-16)

Branch `netting/NR8-first-admin`. Contract: tickets/NR8.md, ISSUES 67–68 (no passwords, pairing-code model).

## What changed
- `core/src/identity.ts`: `issuePairingCode(userId, kind)` is the one code path for pairing codes (hashed, `CODE_TTL_MS` 10 min); `POST /api/v1/pairing-codes` now calls it. New `createFirstAdmin(body)`: body `{name}` strict (same name rules as `POST /users`; a `password` or any other field is 400); in one `BEGIN IMMEDIATE` transaction it checks for an admin, inserts the admin and its one-time `pc` code; returns undefined when an admin exists.
- `core/src/firstRun.ts`: `POST /setup/admin`, registered only with `--first-run`. Loopback-socket and setup-done gate run in `onRequest` (404 before the body is read); JSON only (415); 201 `{user:{id,name,role:"admin"}, pairingCode, expiresAt}`, `cache-control: no-store`; 409 `admin_exists`. Logs only the user id, never the code. `GET /setup` page: name input, code shown once, Finish button; script served from `GET /setup/setup.js` (same gate), no inline script, CSP `default-src 'none'; script-src 'self'; connect-src 'self'; …`, endpoints in `data-` attributes, JSON `fetch` only, no form post.
- `core/src/server.ts`: wires `createAdmin`; `listen()` is idempotent (a second call returns the same URL; the NR8 real-socket test calls it twice).
- `install/GUIDE.md` Step 12: create the admin on the page or with one curl (`{"name":"<admin>"}`), pair the PC with the shown code, then Finish / `POST /setup/complete`; gap note removed; plain-HTTP wording kept; Check covers the paired admin and `setup-done`.

## Results
- `pnpm vitest run`: 2094 passed, 1 failed (below). `install/test/nr8-guide.test.ts`: all pass.
- `pnpm -r run build`: all packages Done except core, which fails only on a type error in `core/test/nr8.test.ts`.

## Wrong tests (for Lydia / the Planner; not edited)
1. `core/test/nr8.test.ts:218` expects `POST /setup/complete` after setup is done to be 404. That contradicts `core/test/nr2-r2.test.ts:73` ("a second POST is 200") and `core/test/nr6.test.ts:381` ("a repeat is 200"), and Step 12 of the guide. Both cannot pass; behaviour kept as NR2 r2 / NR6-9 (200, writes nothing).
2. `core/test/nr8.test.ts:96`: `tsc` error TS2322: the header objects in the loop are a union with optional `undefined` keys, not `Record<string, string>`. Fix: annotate the array as `Record<string, string>[]`. This breaks `core build`.

## Open question
- The pairing code is shown once and expires after 10 minutes. If the admin misses it, there is no device to call `POST /pairing-codes` and `/setup/admin` answers 409. Recovery path needed (A: a loopback-only "new code for the existing admin" while first-run is open). Draft (not yet approved by Grant).

## r1b (Hrongar, 2026-12-16)
Contract: tickets/NR8.md item 5 (A, Draft (not yet approved by Grant)), ISSUES 69. No test edits.
- `core/src/identity.ts`: `reissueFirstAdminCode()`: in one `BEGIN IMMEDIATE` transaction, finds the admin (409 path when none), marks every earlier unused pairing code of that admin used (revoked), and issues a new `pc` code through `issuePairingCode` (hashed, 10 min).
- `core/src/firstRun.ts`: `POST /setup/admin/code`, registered only with `--first-run`; same `onRequest` gate as `/setup/admin` (404 off loopback or once setup is done, before the body is read); JSON only (415); 201 `{pairingCode, expiresAt}` with `cache-control: no-store`; 409 `no_admin`. Logs a line without the code. Setup page: a **New code** button (shown with the pairing step, and after `admin_exists`) that calls it and replaces the shown code.
- `core/src/server.ts`: wires `reissueAdminCode`.
- `install/GUIDE.md` Step 12 (item 4): new-code path if the first code expired (page button or one curl on the host); `/setup/admin/code` listed as gone after setup.

### Results
- `pnpm vitest run`: 2108 passed, 16 todo, 0 failed.
- `pnpm -r run build`: all packages Done.

## Retest (Lydia, 2026-12-16)
Branch `netting/NR8-first-admin` at r1b, review r1 PASS (Farengar).
- `pnpm vitest run` x2: 2108 passed, 16 todo, 0 failed each (114 files passed, 1 skipped).
- `pnpm -r run build`: all packages Done, no errors.
- Result: PASS in the cloud. Host checks (admin create, pair, New code, Finish, speech start, 404, journal) are listed in `TESTER-NOTES.md`, "Run 2b NR8 host check", for Grant on the Boxx.
- Follow-up noted: until Finish any local process can reissue an admin code; `/setup/admin/code` is Draft (not yet approved by Grant).
