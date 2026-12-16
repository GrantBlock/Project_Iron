# NR8 review r1 (Farengar, Reviewer Team A, 2026-12-16)

**Verdict: PASS** (no blocking findings; two notes for Grant).

Run: `pnpm vitest run` 2108 passed, 16 todo, 0 failed. `pnpm -r run build` all Done.

## Security checks
- Gate: `/setup`, `/setup/setup.js`, `/setup/admin`, `/setup/admin/code` check `isLoopbackPeer` (socket `remoteAddress` only, `trustProxy:false`, no header used) and the done latch in `onRequest`, so 404 comes before the body is read. Routes are registered only with `--first-run`. The tailnet bind is a different socket address and is 404; the 127.0.0.1:3800 plain bind is the same loopback gate, so acceptable (same as `/setup/complete`, and the guide already warns against a local reverse proxy). The global Host guard (421 for unlisted Host) also blocks DNS rebinding from a browser on the host.
- CSRF: both POSTs require `application/json` (415 otherwise); a cross-site form cannot send it, and a cross-site fetch needs a preflight and core has no CORS. Strict body: `password` or any extra field is 400.
- Atomic one admin: check plus inserts in one `BEGIN IMMEDIATE` transaction with rollback on error; concurrency test present.
- Code: `randomInt` over the alphabet, SHA-256 hash stored, single use via `/devices/pair`, 10 min TTL; reissue marks every earlier unused code used in the same transaction. Same `issuePairingCode` path as `POST /pairing-codes` (refactor behaviour-preserving).
- Logging: only the user id and fixed strings are logged; bodies are never logged by the Fastify logger; the error handler returns generic messages. Code appears only in the 201 response with `cache-control: no-store`.
- Page: no inline script; script at `/setup/setup.js` under the same gate; CSP `default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'`; no-store; JSON fetch only, no form post. The page clears the code text on Finish.
- After completion: all routes 404 (except the NR2 r2 idempotent `/setup/complete` 200, per ISSUES 69); without `--first-run` nothing is registered.
- Guide Step 12: matches behaviour, placeholders only (`<admin>`, `[lan-ip]`), gap note removed, new-code path and 404 after setup documented.
- Tests: ISSUES 67-69 are narrow and Planner-approved; nr4-guide change replaces a BASE_SHA diff with a one-pointer-line check (not a weakening of intent). No secrets.

## Notes for Grant
1. `POST /setup/admin/code` (and the reissue UI and guide text) is Draft (not yet approved by Grant); approve or drop in the PR.
2. By design, until Finish any local loopback process can request a new code and pair as admin. Acceptable on a single-admin host in the first-run window; the window closes at Finish.
3. Out of ticket scope but harmless: `listen()` made idempotent in `server.ts`.
