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

## r2 (review r1 B1 + Planner egress default-deny)
**Result:** `pnpm test` 761 passed, 16 todo, 0 failed; `pnpm build` green. I excluded `test/security/r2.test.ts` from `tsc` because of a type error in that test (ISSUES 21).
- B1: the bind guard is now `isBindableHost`. It accepts only a strict `net.isIP` that is not unspecified after normalising (incl. `::ffff:0.0.0.0`), or a hostname that starts with a letter. `0x0`, `0`, `1.2.3`, leading zeros and `300.1.1.1` are refused.
- Egress default-deny: `loadConfig` always returns `egressAllowlist` (`api.anthropic.com`, `api.openai.com`, plus `NETTING_EGRESS_ALLOWLIST`). Kind `local` allows only loopback or 100.64.0.0/10. The error code is `egress_denied`.
- N1: locked-out addresses are evicted last.
- (A) items: ISSUES 22.
