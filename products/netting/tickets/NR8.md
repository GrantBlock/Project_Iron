# NR8 — First admin user at first-run (Grant 2026-12-15)

**Level:** Must (before the Boxx install) · **Branch:** `netting/NR8-first-admin` · **Depends on:** NR2 (`POST /setup/complete`).

## Why
Nothing in production creates the first admin user, so `POST /setup/complete` answers 409, no speech token is written and netting-speech never starts (HANDOFF "For Grant: install day", blocker 1).

## Build (Planner A, Grant reviews in the PR; revised by Irileth 2026-12-16: no passwords)
1. `POST /setup/admin` on the first-run page: registered only with `--first-run`, loopback socket only (same gate as `/setup/complete`), JSON only, body `{name}` (name rules as `POST /users`; a `password` field is 400). Creates exactly one user with role `admin` when none exists (409 `admin_exists` otherwise; atomic, concurrent calls make one). Returns 201 `{user:{id,name,role:"admin"}, pairingCode, expiresAt}`: a one-time `pc` pairing code for that admin, stored and expiring like `POST /pairing-codes` (hashed, 10 min), never logged.
2. `GET /setup` shows a name input that calls it, shows the pairing code once, then a Finish button that calls `POST /setup/complete` (JSON `fetch`, no form post).
3. Sign-in afterwards is the normal one: `POST /api/v1/devices/pair` with the code gives a device token (NT03). No passwords anywhere.
4. Guide Step 12: create the admin on the page (or one `curl` with `{"name":"<admin>"}` on the host), pair your PC with the shown code, then finish; remove the "stop and tell the Planner" gap note.
5. (A, Planner 2026-12-16; Draft (not yet approved by Grant):) `POST /setup/admin/code`: same first-run + loopback gate, JSON `{}`. While setup is not complete and the admin exists, issues a fresh one-time `pc` pairing code for that admin (201 `{pairingCode, expiresAt}`, hashed, 10 min) and revokes any earlier unused code for that admin; 409 `no_admin` before the admin exists; 404 after setup completes; code never logged. Guide Step 12 says how to get a new code if the first expired.

## Acceptance (Lydia writes these first)
- Loopback only, first-run only, one admin only, concurrent requests create one admin.
- After it, `POST /setup/complete` writes the speech token and `setup-done`; `/setup*` is then 404.
- The pairing code is never in logs or files; it pairs a device whose user is the admin, once; guide Checks match.
- After completion, in the same process: a repeated `POST /setup/complete` is 200 and writes nothing new; `/setup` and `/setup/admin` are 404. After a restart without `--first-run`, all `/setup*` routes are 404 (NR2 r2, NR6; ISSUES 69).
- `POST /setup/admin/code`: 409 before the admin, 201 and the newest code only works, 404 after completion or off loopback, never logged; guide Step 12 mentions it.
