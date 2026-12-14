# NT03 review r1 (Farengar)

Branch `netting/NT03-identity` @ f39de36 vs `origin/netting/run`. `pnpm install && pnpm test && pnpm build`: 10 files, 51 tests pass, build green. Lydia's tests unchanged between b0ce295 and f39de36.

## Verdict: PASS (no blocking issues)

## Checks
- Auth before routing: `onRequest` hook covers `/api/v1` and every sub-path; only `GET /health` and `POST /devices/pair` skip it; the not-found handler also authenticates, so unknown paths give 401. Runs before body parsing. OK.
- Hashes only: tokens and pairing codes stored as SHA-256 hex; plaintext never persisted or logged (logger off). OK.
- Token entropy: `nt_` + 32 random bytes (256 bit). Code: 8 chars from 30-symbol alphabet via `randomInt` (~39 bits), single use, 10 min. OK with brute-force limit.
- Revoke: every request re-reads the DB and requires device and token not revoked, so 401 is immediate; Headscale expiry failure does not undo it. OK (agent-link close is NT05, as the contract says).
- Scopes/roles: `need`/`needAdmin` on every non-public route; admin needs both role and `admin` scope. Users, pairing codes, PATCH/DELETE devices are admin-only, so a member cannot PATCH scopes or role; defaults never include `admin`; member-owned device scopes are capped to kind defaults. OK.
- Brute force: 5 wrong codes per address in 15 min then 429, even for a correct code; same 401 for unknown, expired, used. OK.
- Error bodies: exactly `{ code, message }` with fixed strings; token never echoed; parse errors generic. OK.
- Test hook: `createCore` throws when `testHook` is set on a non-loopback host; bootstrap needs both flags. `dataDir` removed from `/__netting/state`. OK.
- Secrets: none in the diff; fixtures are placeholders.

## Nits (not blocking)
1. Token lookup is `WHERE token_hash = ?` in SQLite, not `timingSafeEqual`. Not exploitable (the lookup key is a SHA-256 of the presented token, so timing leaks nothing usable), but if the brief wants an explicit constant-time compare, select by id or add `timingSafeEqual` on the hash.
2. `fails` map grows without bound (entries only cleared per address on access/success); add a periodic sweep.
3. PATCH `/users/:id` can demote or rename the last admin; guard against zero admins.
4. Wrong `kind` with a valid code returns 400 and is not counted as a failure; it confirms a code is valid. Count it, or return the same 401.
5. `HEAD /api/v1/health` (auto head route) requires a token; harmless.
6. Pairing endpoint trusts `req.ip`; set `trustProxy` deliberately when a reverse proxy lands.
