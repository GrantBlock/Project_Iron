# NR8 — First admin user at first-run (Grant 2026-12-15)

**Level:** Must (before the Boxx install) · **Branch:** `netting/NR8-first-admin` · **Depends on:** NR2 (`POST /setup/complete`).

## Why
Nothing in production creates the first admin user, so `POST /setup/complete` answers 409, no speech token is written and netting-speech never starts (HANDOFF "For Grant: install day", blocker 1).

## Build (Planner A, Grant reviews in the PR)
1. `POST /setup/admin` on the first-run page: registered only with `--first-run`, loopback socket only (same gate as `/setup/complete`), JSON only, creates exactly one user with role `admin` when none exists (409 `admin_exists` otherwise), password rules as the existing user creation (NT03), never logs the password.
2. `GET /setup` shows a create-admin form that calls it, then a Finish button that calls `POST /setup/complete`.
3. The response returns nothing secret; sign-in afterwards uses the normal login.
4. Guide Step 12: create the admin on the page (or with one `curl` on the host), then finish; remove the "stop and tell the Planner" gap note.

## Acceptance (Lydia writes these first)
- Loopback only, first-run only, one admin only, concurrent requests create one admin.
- After it, `POST /setup/complete` writes the speech token and `setup-done`; `/setup*` is then 404.
- No password in logs; hygiene tests pass; guide Checks match.
