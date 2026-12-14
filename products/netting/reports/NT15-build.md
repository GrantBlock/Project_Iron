# NT15 build (Hrongar)

**Branch:** `netting/NT15-security` · **Result:** `pnpm test` 691 passed, 1 failed (test defect, ISSUES 19), 16 todo; `pnpm build` green.

## Built
- `core/src/security.ts`: wildcard-bind guard, Host allowlist hook (421 `misdirected`, runs first), `safeEqualHash` (timingSafeEqual), `BoundedMap` (10,000), Fastify logger options (Authorization redacted, no query strings or bodies).
- `core/src/egress.ts`: `assertAllowedEgress` + `EgressBlockedError`; AI `endpoint` checked on PUT/test/run when `egressAllowlist` is set (ISSUES 12).
- `core/src/main.ts`: `loadConfig(env)`, starts core when run; test hook only with a loopback bind.
- Hooks in `server.ts` (`allowedHosts`, `logger`, `bodyLimit` 1 MB, `trustProxy: false`, `stats()`), `identity.ts` (413 `too_large`, token confirm, bounded map, wrong kind counts, last admin 409, HEAD `/health` public, `DELETE /users/{id}` guard).

## Open
- ISSUES 19: missing-Host test can't fail as written (inject fills `localhost:80`).
- ISSUES 20: (A) items from the build.
